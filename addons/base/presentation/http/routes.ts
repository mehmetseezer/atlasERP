import type { HttpRegistry } from "@atlas/sdk";
import * as users from "./controllers/users.controller.ts";
import {
  roleControllers,
  type PermissionCatalog,
} from "./controllers/roles.controller.ts";
import * as companies from "./controllers/companies.controller.ts";

/** Sistem yönetimi ekranları: /base/... (PDF Base "Ekranlar ve menü"). */
export function registerRoutes(
  http: HttpRegistry,
  catalog: PermissionCatalog,
): void {
  const roles = roleControllers(catalog);
  const userRead = { permission: "base.user.read" };
  const userManage = { permission: "base.user.manage" };
  http.route({
    method: "GET",
    path: "/users",
    name: "users.index",
    access: userRead,
    handle: users.index,
  });
  http.route({
    method: "GET",
    path: "/users/new",
    name: "users.new",
    access: userManage,
    handle: users.create,
  });
  http.route({
    method: "POST",
    path: "/users",
    name: "users.store",
    access: userManage,
    handle: users.store,
  });
  http.route({
    method: "GET",
    path: "/users/:id",
    name: "users.show",
    access: userRead,
    handle: users.show,
  });
  http.route({
    method: "POST",
    path: "/users/:id",
    name: "users.update",
    access: userManage,
    handle: users.update,
  });
  http.route({
    method: "POST",
    path: "/users/:id/password",
    name: "users.password",
    access: userManage,
    handle: users.password,
  });

  const roleRead = { permission: "base.role.read" };
  const roleManage = { permission: "base.role.manage" };
  http.route({
    method: "GET",
    path: "/roles",
    name: "roles.index",
    access: roleRead,
    handle: roles.index,
  });
  http.route({
    method: "GET",
    path: "/roles/new",
    name: "roles.new",
    access: roleManage,
    handle: roles.create,
  });
  http.route({
    method: "POST",
    path: "/roles",
    name: "roles.store",
    access: roleManage,
    handle: roles.store,
  });
  http.route({
    method: "GET",
    path: "/roles/:id",
    name: "roles.show",
    access: roleRead,
    handle: roles.show,
  });
  http.route({
    method: "POST",
    path: "/roles/:id",
    name: "roles.update",
    access: roleManage,
    handle: roles.update,
  });

  const companyRead = { permission: "base.company.read" };
  const companyManage = { permission: "base.company.manage" };
  http.route({
    method: "GET",
    path: "/companies",
    name: "companies.index",
    access: companyRead,
    handle: companies.index,
  });
  http.route({
    method: "GET",
    path: "/companies/new",
    name: "companies.new",
    access: companyManage,
    handle: companies.create,
  });
  http.route({
    method: "POST",
    path: "/companies",
    name: "companies.store",
    access: companyManage,
    handle: companies.store,
  });
  http.route({
    method: "GET",
    path: "/companies/:id",
    name: "companies.show",
    access: companyRead,
    handle: companies.show,
  });
  http.route({
    method: "POST",
    path: "/companies/:id",
    name: "companies.update",
    access: companyManage,
    handle: companies.update,
  });
}
