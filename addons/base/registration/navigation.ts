import type { NavigationRegistry } from "@atlas/sdk";

/** Modül seçicide "Sistem yönetimi" (PDF Base "Ekranlar ve menü"). */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({
    id: "admin",
    label: "Sistem yönetimi",
    icon: "ti ti-settings",
    route: "users.index",
    order: 1000,
    children: [
      {
        id: "admin.access",
        label: "Kullanıcılar ve yetki",
        icon: "ti ti-users",
        route: "users.index",
        children: [
          {
            id: "admin.users",
            label: "Kullanıcılar",
            icon: "ti ti-users",
            route: "users.index",
          },
          {
            id: "admin.roles",
            label: "Roller",
            icon: "ti ti-shield",
            route: "roles.index",
          },
        ],
      },
      {
        id: "admin.org",
        label: "Kuruluş",
        icon: "ti ti-building",
        route: "companies.index",
        children: [
          {
            id: "admin.companies",
            label: "Şirketler",
            icon: "ti ti-building",
            route: "companies.index",
          },
        ],
      },
    ],
  });
}
