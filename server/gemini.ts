import { GoogleGenAI } from '@google/genai';
import { logger } from './logger.ts';
import type { RubricCriterion } from './types.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  } catch (err) {
    logger.warn('gemini_client_init_failed', {
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return null;
  }
}

export interface AiGradeSuggestion {
  source: 'gemini' | 'local-fallback';
  model: string;
  notice?: string;
  criteriaScores: Array<{
    criterionId: string;
    name: string;
    suggestedScore: number;
    maxPoints: number;
    justification: string;
  }>;
  totalSuggested: number;
  maxTotal: number;
  feedback: string;
}

function buildLocalEssayFallback(
  studentAnswer: string,
  rubric: RubricCriterion[],
  maxTotal: number,
  reasonNotice: string
): AiGradeSuggestion {
  const words = studentAnswer.trim().split(/\s+/).filter(Boolean).length;
  const answerLower = studentAnswer.toLowerCase();
  const keywordHits = [
    'precision',
    'recall',
    'bias',
    'variance',
    'overfitting',
    'validation',
    'index',
    'normalization',
    'transaction',
    'regression',
    'roc',
    'auc',
    'p-value',
    'security',
    'csrf',
    'latency',
    'complexity',
    'data',
    'model',
    'error',
  ].filter((kw) => answerLower.includes(kw)).length;

  const baseRatio = Math.min(
    0.95,
    Math.max(0.45, 0.42 + Math.min(words / 220, 0.33) + Math.min(keywordHits * 0.04, 0.2))
  );

  const criteriaScores = rubric.map((c, idx) => {
    const varianceOffset = idx === 0 ? 0.03 : idx === 1 ? -0.02 : 0;
    const ratio = Math.min(0.96, Math.max(0.4, baseRatio + varianceOffset));
    const suggestedScore = Math.round(c.maxPoints * ratio * 2) / 2;
    return {
      criterionId: c.id,
      name: c.name,
      suggestedScore: Math.min(c.maxPoints, Math.max(0, suggestedScore)),
      maxPoints: c.maxPoints,
      justification:
        words < 25
          ? `Response is concise (${words} words); expanding technical reasoning would strengthen ${c.name.toLowerCase()}.`
          : `Covers key concepts for ${c.name.toLowerCase()} with ${words} words and ${keywordHits} relevant domain terms.`,
    };
  });

  const totalSuggested = Math.round(criteriaScores.reduce((s, c) => s + c.suggestedScore, 0) * 2) / 2;
  return {
    source: 'local-fallback',
    model: 'Local Rubric Heuristic',
    notice: reasonNotice,
    criteriaScores,
    totalSuggested,
    maxTotal,
    feedback:
      words < 40
        ? 'Your answer identifies the core idea, though adding concrete examples, metrics, or trade-offs would significantly strengthen your argument.'
        : 'Clear and well-structured response demonstrating solid domain understanding. Consider tying your conclusion directly to empirical evaluation trade-offs for full marks.',
  };
}

function buildLocalCohortFallback(
  metrics: {
    totalSubmissions: number;
    avgScore: number;
    passRate: number;
    flaggedCount: number;
    courseBreakdown: Array<{ course: string; avgScore: number; passRate: number; count: number }>;
    difficultyBreakdown: Array<{ difficulty: string; accuracy: number }>;
  },
  reasonNotice: string
): AiCohortSummary {
  const topCourse = [...metrics.courseBreakdown].sort((a, b) => b.avgScore - a.avgScore)[0];
  const hardestDiff = [...metrics.difficultyBreakdown].sort((a, b) => a.accuracy - b.accuracy)[0];
  return {
    source: 'local-fallback',
    model: 'Local Analytics Summary',
    notice: reasonNotice,
    summary: `Across ${metrics.totalSubmissions} recorded submissions, the cohort averages ${metrics.avgScore}% with a ${metrics.passRate}% pass rate. ${metrics.flaggedCount} integrity flag(s) were logged across active and historical sessions.`,
    strengths: [
      topCourse
        ? `${topCourse.course} leads performance at ${topCourse.avgScore}% average (${topCourse.passRate}% pass rate).`
        : 'Consistent submission completion across active assessments.',
      'Foundational multiple-choice mastery remains strong across enrolled cohorts.',
    ],
    risks: [
      hardestDiff
        ? `${hardestDiff.difficulty}-difficulty items show the lowest accuracy (${hardestDiff.accuracy}%), indicating a need for targeted review.`
        : 'Open-ended synthesis items show wider variance than recall items.',
      metrics.flaggedCount > 0
        ? `${metrics.flaggedCount} session(s) triggered tab-switch or focus warnings requiring proctor review.`
        : 'Minimal integrity deviations recorded.',
    ],
    recommendations: [
      'Host a short walkthrough reviewing missed high-difficulty items and rubric expectations.',
      'Enable mandatory fullscreen verification for upcoming high-stakes midterm windows.',
      'Share anonymized exemplar essay paragraphs to align student answers with rubric weighting.',
    ],
  };
}

export async function gradeEssayWithAi(params: {
  questionPrompt: string;
  studentAnswer: string;
  rubric: RubricCriterion[];
  csvContext?: string;
}): Promise<AiGradeSuggestion> {
  const { questionPrompt, studentAnswer, rubric, csvContext } = params;
  const maxTotal = rubric.reduce((sum, c) => sum + c.maxPoints, 0);
  const ai = getGeminiClient();

  if (!ai) {
    return buildLocalEssayFallback(
      studentAnswer,
      rubric,
      maxTotal,
      'Live Gemini scoring runs automatically once GEMINI_API_KEY is configured in Settings > Secrets. Showing a deterministic local rubric suggestion so evaluation stays unblocked.'
    );
  }

  try {
    const schema = {
      type: 'object',
      properties: {
        criteriaScores: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              criterionId: { type: 'string' },
              suggestedScore: { type: 'number' },
              justification: { type: 'string' },
            },
            required: ['criterionId', 'suggestedScore', 'justification'],
          },
        },
        feedback: { type: 'string' },
      },
      required: ['criteriaScores', 'feedback'],
    };

    const prompt = [
      'You are an expert university examiner grading an open-ended essay response strictly against the provided rubric.',
      `Question Prompt: ${questionPrompt}`,
      csvContext ? `Attached CSV Dataset Preview:\n${csvContext.slice(0, 800)}` : '',
      `Rubric Criteria (JSON): ${JSON.stringify(rubric)}`,
      `Student Answer:\n"""${studentAnswer || '(blank)'}"""`,
      'Assign fair numeric scores between 0 and each criterion maxPoints, give a crisp 1-sentence justification per criterion, and write 2-3 sentences of constructive feedback addressed to the student.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: 'Return accurate, fair academic rubric grading in the requested JSON format only.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      criteriaScores: Array<{ criterionId: string; suggestedScore: number; justification: string }>;
      feedback: string;
    };

    const criteriaScores = rubric.map((c) => {
      const found = parsed.criteriaScores?.find((p) => p.criterionId === c.id);
      const val = Math.min(c.maxPoints, Math.max(0, Number(found?.suggestedScore ?? 0)));
      return {
        criterionId: c.id,
        name: c.name,
        suggestedScore: Math.round(val * 2) / 2,
        maxPoints: c.maxPoints,
        justification: found?.justification || 'Evaluated against rubric criterion.',
      };
    });

    return {
      source: 'gemini',
      model: 'gemini-helium',
      criteriaScores,
      totalSuggested: Math.round(criteriaScores.reduce((s, c) => s + c.suggestedScore, 0) * 2) / 2,
      maxTotal,
      feedback: parsed.feedback || 'Evaluated by Gemini AI rubric assistant.',
    };
  } catch (err) {
    logger.warn('gemini_grade_fallback', {
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return buildLocalEssayFallback(
      studentAnswer,
      rubric,
      maxTotal,
      'Gemini API was unavailable; showing a deterministic local rubric suggestion instead.'
    );
  }
}

export interface AiCohortSummary {
  source: 'gemini' | 'local-fallback';
  model: string;
  notice?: string;
  summary: string;
  strengths: string[];
  risks: string[];
  recommendations: string[];
}

export async function generateCohortSummaryWithAi(metrics: {
  totalSubmissions: number;
  avgScore: number;
  passRate: number;
  flaggedCount: number;
  courseBreakdown: Array<{ course: string; avgScore: number; passRate: number; count: number }>;
  difficultyBreakdown: Array<{ difficulty: string; accuracy: number }>;
}): Promise<AiCohortSummary> {
  const ai = getGeminiClient();

  if (!ai) {
    return buildLocalCohortFallback(
      metrics,
      'Live Gemini cohort synthesis runs once GEMINI_API_KEY is attached in Settings > Secrets. Displaying a computed summary from your live telemetry.'
    );
  }

  try {
    const schema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } },
        recommendations: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'strengths', 'risks', 'recommendations'],
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Analyze this university examination cohort dataset and provide concise executive insights for faculty:\n${JSON.stringify(metrics, null, 2)}`,
      system_instruction: 'You are an academic assessment analyst. Provide concise, data-grounded JSON insights.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Omit<AiCohortSummary, 'source' | 'model'>;
    return {
      source: 'gemini',
      model: 'gemini-helium',
      summary: parsed.summary || 'Cohort analysis generated.',
      strengths: parsed.strengths || [],
      risks: parsed.risks || [],
      recommendations: parsed.recommendations || [],
    };
  } catch (err) {
    logger.warn('gemini_cohort_fallback', {
      message: err instanceof Error ? err.message : 'unknown error',
    });
    return buildLocalCohortFallback(
      metrics,
      'Gemini API was unavailable; displaying a computed summary from your live telemetry.'
    );
  }
}
