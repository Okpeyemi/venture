'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  DatabaseIcon,
  GlobalSearchIcon,
  Home01Icon,
  HugeiconsIcon,
  Logout03Icon,
  Settings02Icon,
  Target02Icon,
  UserGroupIcon,
} from '@/components/icons';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar';

const NAV = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: Home01Icon },
  { href: '/admin/missions', label: 'Missions', icon: Target02Icon },
  { href: '/admin/clients', label: 'Clients', icon: UserGroupIcon },
  { href: '/admin/investors', label: 'Investors', icon: GlobalSearchIcon },
  { href: '/admin/data', label: 'Data', icon: DatabaseIcon },
];

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="px-2 py-1.5">
          <p className="font-semibold">venture-app</p>
          <p className="text-xs text-muted-foreground">Fundraising consulting</p>
        </div>
      </SidebarHeader>

      <SidebarSeparator />

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active}>
                      <Link href={item.href}>
                        <HugeiconsIcon icon={item.icon} size={18} />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link href="/admin/settings">
                <HugeiconsIcon icon={Settings02Icon} size={18} />
                <span>Settings</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <form action="/auth/signout" method="post">
              <SidebarMenuButton type="submit" className="w-full">
                <HugeiconsIcon icon={Logout03Icon} size={18} />
                <span>Logout</span>
              </SidebarMenuButton>
            </form>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
