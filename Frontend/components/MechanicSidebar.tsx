"use client";

import PortalShell from "./PortalShell";
import {
  ClipboardList,
  LayoutDashboard,
  Store,
} from "lucide-react";

const links = [
  { name: "Dashboard", href: "/mechanic", icon: LayoutDashboard },
  { name: "Repair Requests", href: "/mechanic/requests", icon: ClipboardList },
  { name: "My Shop", href: "/mechanic/shop", icon: Store },
];

const groups = [{ links }];

export default function MechanicSidebar({ controls, children }: {
  controls: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PortalShell groups={groups} controls={controls} portal="Mechanic navigation">
      {children}
    </PortalShell>
  );
}
