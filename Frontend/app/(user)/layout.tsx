import UserSidebar from "@/components/UserSidebar";
import UserMenu from "@/components/UserMenu";
import NotificationBell from "@/components/NotificationBell";

export default function UserLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <UserSidebar controls={
      <>
        <NotificationBell />
        <div className="h-6 w-px bg-white/20" />
        <UserMenu />
      </>
    }>
      {children}
    </UserSidebar>
  );
}
