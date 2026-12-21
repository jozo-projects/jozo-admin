// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Role } from '@/constants/enum';
import { RoleChangeButton } from './RoleChangeButton';

const auth = vi.hoisted(() => ({ admin: true }));
vi.mock('@/hooks/usePermission', () => ({ useIsAdmin: () => auth.admin }));

it('only allows admins to promote users and members or return staff to membership', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const updateUser = vi.fn();
  const onChanged = vi.fn();
  document.body.append(host);
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const choose = async (label: string) => {
    const action = Array.from(dialog()!.querySelectorAll('button')).find(b => b.textContent === label);
    await act(async () => action!.click());
  };
  const render = async (role: Role, pending = false) => {
    await act(async () => root.render(createElement(RoleChangeButton, {
      user: { _id: 'a', name: 'An', phone_number: '0900', role }, updateUser, pending, onChanged,
    })));
    return host.querySelector('button');
  };
  try {
    auth.admin = false;
    expect(await render(Role.User)).toBeNull();
    expect(await render(Role.Member)).toBeNull();
    expect(await render(Role.Staff)).toBeNull();
    auth.admin = true;
    expect(await render(Role.Admin)).toBeNull();
    for (const [from, to] of [[Role.User, Role.Staff], [Role.Member, Role.Staff], [Role.Staff, Role.Member]]) {
      expect((await render(from))?.textContent).toBe(to === Role.Staff ? 'Chuyển thành nhân viên' : 'Chuyển thành thành viên');
      expect((await render(from, true))?.disabled).toBe(true);
      const button = await render(from);
      await act(async () => button!.click());
      expect(dialog()?.textContent).toContain('An');
      expect(dialog()?.textContent).toContain('0900');
      await choose('Hủy');
      expect(dialog()).toBeNull();
      expect(updateUser).not.toHaveBeenCalled();
      await act(async () => button!.click());
      await choose('Xác nhận');
      expect(dialog()).toBeNull();
      expect(updateUser).toHaveBeenCalledTimes(1);
      expect(updateUser).toHaveBeenCalledWith({ id: 'a', data: { role: to } }, { onSuccess: onChanged });
      expect(onChanged).not.toHaveBeenCalled();
      updateUser.mockClear();
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
