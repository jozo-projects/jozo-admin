import type { User } from "@/@types/user";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Role } from "@/constants/enum";
import { useIsAdmin } from "@/hooks/usePermission";
import type { useUsers } from "@/hooks/use-users";

type Props = {
  user: Pick<User, "_id" | "role" | "name" | "full_name" | "username" | "phone_number">;
  updateUser: ReturnType<typeof useUsers>["updateUser"];
  pending: boolean;
  onChanged: () => void;
};

export function RoleChangeButton({ user, updateUser, pending, onChanged }: Props) {
  const isAdmin = useIsAdmin();
  const promote = user.role === Role.User || user.role === Role.Member;
  if (!isAdmin || !user._id || (!promote && user.role !== Role.Staff)) return null;

  const target = promote ? "nhân viên" : "thành viên";
  const identity = [user.name || user.full_name, user.username, user.phone_number]
    .filter(Boolean).join(" · ") || user._id;

  function confirmChange() {
    if (pending) return;
    updateUser(
      { id: user._id, data: { role: promote ? Role.Staff : Role.Member } },
      { onSuccess: onChanged },
    );
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={pending}>
          Chuyển thành {target}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Chuyển thành {target}?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            Tài khoản <strong>{identity}</strong> sẽ {promote ? "được cấp" : "mất"} quyền nhân viên. Các chỉnh sửa khác chưa lưu sẽ bị bỏ qua.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Hủy</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={confirmChange}>
            Xác nhận
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
