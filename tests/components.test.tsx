// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type ColumnDef } from '../src/components/ui/DataTable';
import { Modal } from '../src/components/ui';

interface RowItem {
  id: string;
  name: string;
  score: number;
}

const sampleRows: RowItem[] = [
  { id: '1', name: 'Alice Chen', score: 92 },
  { id: '2', name: 'Marcus Patel', score: 78 },
  { id: '3', name: 'Elena Brooks', score: 85 },
];

const columns: ColumnDef<RowItem>[] = [
  {
    id: 'name',
    header: 'Student',
    accessor: (r) => r.name,
    sortValue: (r) => r.name,
  },
  {
    id: 'score',
    header: 'Score',
    accessor: (r) => `${r.score}%`,
    sortValue: (r) => r.score,
    align: 'right',
  },
];

describe('UI Components', () => {
  it('filters, sorts, and renders empty state in DataTable', () => {
    render(
      <DataTable
        rows={sampleRows}
        columns={columns}
        searchPlaceholder="Search students"
        searchPredicate={(r, q) => r.name.toLowerCase().includes(q)}
        emptyTitle="No students found"
      />
    );

    expect(screen.getAllByText('Alice Chen').length).toBeGreaterThan(0);

    // Sort by score ascending then descending
    const scoreBtn = screen.getByRole('button', { name: 'Score' });
    fireEvent.click(scoreBtn);
    const bodyRowsAsc = screen.getAllByRole('row');
    expect(bodyRowsAsc[1].textContent).toContain('Marcus Patel');

    fireEvent.click(scoreBtn);
    const bodyRowsDesc = screen.getAllByRole('row');
    expect(bodyRowsDesc[1].textContent).toContain('Alice Chen');

    // Filter down to a single student
    const searchInput = screen.getByRole('searchbox', { name: 'Search students' });
    fireEvent.change(searchInput, { target: { value: 'elena' } });
    expect(screen.getAllByText('Elena Brooks').length).toBeGreaterThan(0);
    expect(screen.queryByText('Alice Chen')).not.toBeInTheDocument();

    // Filter with zero matches displays empty state
    fireEvent.change(searchInput, { target: { value: 'zzzzz' } });
    expect(screen.getByText('No students found')).toBeInTheDocument();
  });

  it('closes Modal on Escape key and sets dialog ARIA attributes', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Confirm Policy" onClose={onClose}>
        <p>Modal content body</p>
      </Modal>
    );

    const dialog = screen.getByRole('dialog', { name: 'Confirm Policy' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Modal content body')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
