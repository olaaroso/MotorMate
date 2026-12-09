"use client";

import PortalShell from "./PortalShell";
import {
  CalendarDays,
  Car,
  ClipboardList,
  Hammer,
  LayoutDashboard,
  MapPin,
  MessagesSquare,
  Package,
  Wrench,
} from "lucide-react";

const groups = [
  { links: [
    { name: "Dashboard", href: "/userDashboard", icon: LayoutDashboard },
  ] },
  { title: "Vehicle care", links: [
    { name: "My Garage", href: "/garage", icon: Car },
    { name: "Maintenance", href: "/maintenance", icon: Wrench },
    { name: "Find Mechanics", href: "/mechanics", icon: MapPin },
    { name: "My Appointments", href: "/appointments", icon: ClipboardList },
  ] },
  { title: "ToolDrop", links: [
    { name: "ToolDrop", href: "/tooldrop", icon: Hammer },
    { name: "Tool Inventory", href: "/myTools", icon: Package },
    { name: "My Rentals", href: "/rentals", icon: CalendarDays },
  ] },
  { links: [{ name: "Community", href: "/community", icon: MessagesSquare }] },
];


export default function UserSidebar({ controls, children }: {
  controls: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PortalShell groups={groups} controls={controls} portal="User navigation">
      {children}
    </PortalShell>
  );
}
