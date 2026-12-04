import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AvatarStack } from '@/components/ui/avatar';
import { Progress } from '@/components/ui/progress';

describe('Button', () => {
  it('defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'button');
  });

  it('is disabled and aria-busy while loading, and ignores clicks', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Sign in
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders its child element when asChild is set', () => {
    render(
      <Button asChild>
        <a href="/files">My files</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'My files' });
    expect(link).toHaveAttribute('href', '/files');
    expect(link.className).toContain('bg-primary');
  });
});

describe('Field', () => {
  it('links the label, hint and error to the control', () => {
    const { rerender } = render(
      <Field label="Email" hint="Work email">
        {(p) => <Input {...p} />}
      </Field>,
    );
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(input).toHaveAccessibleDescription('Work email');

    rerender(
      <Field label="Email" hint="Work email" error="Enter a valid email">
        {(p) => <Input {...p} />}
      </Field>,
    );
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/Enter a valid email/);
  });
});

describe('PasswordInput', () => {
  it('toggles visibility with an accessible, pressed-state button', async () => {
    render(
      <Field label="Password">
        {(p) => <PasswordInput {...p} defaultValue="correct horse" />}
      </Field>,
    );
    const input = screen.getByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');

    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

function ConfirmHarness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Revoke access?"
        description="bob@example.com will lose access to Exam-Results.pdf."
        confirmLabel="Revoke access"
        onConfirm={onConfirm}
      />
    </>
  );
}

describe('ConfirmDialog', () => {
  it('names the affected person and file, and focuses Cancel first', () => {
    render(<ConfirmHarness onConfirm={vi.fn()} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Revoke access?' });
    expect(dialog).toHaveAccessibleDescription(/bob@example.com.*Exam-Results.pdf/);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('calls onConfirm from the destructive button', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Revoke access' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape without confirming', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('AvatarStack', () => {
  it('shows up to max avatars plus an overflow count, with a group label', () => {
    render(<AvatarStack emails={['a@x.io', 'b@x.io', 'c@x.io', 'd@x.io', 'e@x.io']} max={3} />);
    expect(screen.getByRole('group', { name: 'Shared with 5 people' })).toBeInTheDocument();
    expect(screen.getByText('+2')).toHaveAttribute('title', 'd@x.io, e@x.io');
  });
});

describe('Progress', () => {
  it('exposes value and label to assistive tech and clamps the range', () => {
    render(<Progress value={140} label="Uploading report.pdf" />);
    const bar = screen.getByRole('progressbar', { name: 'Uploading report.pdf' });
    expect(bar).toHaveAttribute('aria-valuenow', '100');
  });
});

describe('Button with aria-disabled', () => {
  it('stays focusable for tooltips but does not fire clicks', async () => {
    const onClick = vi.fn();
    render(
      <Button aria-disabled="true" onClick={onClick}>
        Download
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Download' });
    expect(button).not.toBeDisabled();
    button.focus();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
