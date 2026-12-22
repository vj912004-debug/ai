import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable } from '../data-table';
import type { TablePayload } from '@/api/types';

const table: TablePayload = {
  title: 'Low stock',
  columns: [
    { key: 'name', label: 'Material' },
    { key: 'qty', label: 'Qty', type: 'number' },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  rows: Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i + 1}`, qty: (i * 7) % 13, status: i % 2 ? 'Low' : 'OK' })),
};

const firstCellTexts = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent);

describe('DataTable', () => {
  it('paginates, sorts and filters rows', async () => {
    const user = userEvent.setup();
    render(<DataTable table={table} />);
    expect(screen.getByText('12 rows')).toBeInTheDocument();
    expect(firstCellTexts()).toHaveLength(10);
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sort by Qty' }));
    const asc = screen.getAllByRole('row').slice(1).map((r) => Number(within(r).getAllByRole('cell')[1].textContent));
    expect(asc).toEqual([...asc].sort((a, b) => a - b));

    await user.type(screen.getByLabelText('Filter rows'), 'Item 1');
    // Item 1, Item 10, Item 11, Item 12
    expect(screen.getByText('4 of 12 rows')).toBeInTheDocument();
    expect(firstCellTexts().sort()).toEqual(['Item 1', 'Item 10', 'Item 11', 'Item 12']);
  });

  it('renders status values as badges', () => {
    render(<DataTable table={{ ...table, rows: table.rows.slice(0, 2) }} />);
    expect(screen.getByText('OK').className).toMatch(/success/);
  });
});
