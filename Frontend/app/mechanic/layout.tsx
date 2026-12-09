import MechanicSidebar from "@/components/MechanicSidebar";
import MechanicMenu from "@/components/MechanicMenu";
import NotificationBell from "@/components/NotificationBell";

export default function MechanicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <MechanicSidebar controls={
      <>
        <NotificationBell notificationsHref="/mechanic/notifications" />
        <div className="h-6 w-px bg-white/20" />
        <MechanicMenu />
      </>
    }>
      {children}
    </MechanicSidebar>
  );
}
