import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { Composer } from '../composer';

describe('Composer', () => {
  it('sends on Enter, keeps Shift+Enter as newline, and clears', async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Composer onSend={onSend} onStop={() => {}} streaming={false} />);
    const box = screen.getByLabelText('Message');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    await user.type(box, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(box).toHaveValue('line one\nline two');
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('line one\nline two', []);
    expect(box).toHaveValue('');
  });

  it('shows a stop button while streaming', async () => {
    const onStop = vi.fn();
    render(<Composer onSend={() => {}} onStop={onStop} streaming />);
    await userEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
    expect(onStop).toHaveBeenCalled();
  });
});
