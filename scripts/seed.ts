import { getSeedDemoPassword } from '../server/config.ts';
import { createSeedState } from '../server/seedData.ts';
import { getRepository } from '../server/store.ts';

const demoPassword = getSeedDemoPassword();
const repo = getRepository();
const state = createSeedState(demoPassword);
repo.clear?.();
repo.save(state);

console.log('====================================================');
console.log(' ExamShield Pro — Opt-In Demo Database Seeded');
console.log('====================================================');
console.log(` Storage Driver : ${repo.driver}`);
console.log(` Database Path  : ${repo.location}`);
console.log(` Users Seeded   : ${state.users.length}`);
console.log(` Exams Seeded   : ${state.exams.length}`);
console.log(` Questions      : ${state.questions.length}`);
console.log('----------------------------------------------------');
console.log(' Demo Accounts (set SEED_DEMO_PASSWORD to customize):');
for (const u of state.users.filter((x) => x.isDemoAccount)) {
  console.log(`   ${u.role.padEnd(12)} ${u.institutionalId}  ${u.email}`);
}
console.log(' Note: Normal server startup never runs this script automatically.');
console.log('====================================================');
repo.close();
