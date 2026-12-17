import type { HttpContext } from "@adonisjs/core/http";
import type {
  HttpRequestContext,
  HttpResponse,
  PanelSlot,
  RenderedPanel,
  TurboStream,
} from "@atlas/sdk";
import {
  AuthenticationError,
  AuthorizationError,
  InfrastructureError,
} from "@atlas/kernel";
import { SecurityTokens } from "@atlas/core-security";
import { ServicesTokens } from "@atlas/core-services";
import {
  RuntimeTokens,
  type PresentationRegistry,
  type RegisteredRoute,
} from "@atlas/core-runtime";
import { atlasApplication } from "./atlas_state.ts";

const INTERNAL_FIELDS = new Set(["_csrf", "_method"]);
const TURBO_STREAM = "text/vnd.turbo-stream.html";

/**
 * Modül route'larını AdonisJS router'ına bağlayan adaptör (PDF 3.8).
 * Her istek için: route izni (kimlik → 401, izin → 403; PDF 8.4 adım 5 ve 8'in
 * HTTP katmanındaki karşılığı) → framework'süz HttpRequestContext →
 * modül handler'ı (yalnızca komut/sorgu üretir; bus aynı denetimleri ayrıca
 * yapar) → yanıt (Edge view, Turbo Stream, yönlendirme, JSON).
 */
export function routeHandler(route: RegisteredRoute) {
  return async (ctx: HttpContext) => {
    const atlas = atlasApplication();
    const access = route.definition.access;
    if ("permission" in access) {
      const principal = ctx.atlas.principal;
      if (!principal)
        throw new AuthenticationError(
          "Bu sayfa için oturum açmanız gerekiyor.",
        );
      const allowed = await atlas.container
        .resolve(SecurityTokens.Authorizer)
        .can(principal, access.permission, ctx.atlas.companyId);
      if (!allowed)
        throw new AuthorizationError("Bu sayfaya erişim yetkiniz yok.");
    }
    const presentation = atlas.container.resolve(RuntimeTokens.Presentation);
    const bus = atlas.bus();
    const body = Object.fromEntries(
      Object.entries(ctx.request.body()).filter(
        ([key]) => !INTERNAL_FIELDS.has(key),
      ),
    );
    const request: HttpRequestContext = Object.freeze({
      method: route.method,
      path: ctx.request.url(),
      params: Object.freeze({ ...(ctx.params as Record<string, string>) }),
      query: Object.freeze({ ...ctx.request.qs() }),
      body: Object.freeze(body),
      turboFrame: ctx.request.header("turbo-frame") ?? undefined,
      acceptsTurboStream: (ctx.request.header("accept") ?? "").includes(
        TURBO_STREAM,
      ),
      commands: bus,
      queries: bus,
      panels: async (slot: PanelSlot<unknown>, input: unknown) => {
        const authorizer = atlas.container.resolve(SecurityTokens.Authorizer);
        const loaded = await atlas.container
          .resolve(ServicesTokens.Extensions)
          .loadPanels(slot.name, input, {
            principal: ctx.atlas.principal,
            can: async (p, permission) =>
              authorizer.can(p, permission, ctx.atlas.companyId),
            queries: bus,
            onError: (panel, error) =>
              atlas.logger.error("panel yüklenemedi", {
                panel,
                slot: slot.name,
                error,
              }),
          });
        const rendered: RenderedPanel[] = [];
        for (const p of loaded) {
          // Katkı yapan modül yalnızca kendi şablonunu render eder (kayıtta doğrulandı).
          const html = await ctx.view.render(p.template, { ...p.data });
          rendered.push({ id: p.id, title: p.title, html });
        }
        return rendered;
      },
      can: async (permission: string) =>
        !!ctx.atlas.principal &&
        (await atlas.container
          .resolve(SecurityTokens.Authorizer)
          .can(ctx.atlas.principal, permission, ctx.atlas.companyId)),
      url: (name: string, params?: Readonly<Record<string, string | number>>) =>
        urlFor(presentation, `${route.owner}.${name}`, params),
    });
    const response = await route.definition.handle(request);
    return send(ctx, route, response);
  };
}

export function urlFor(
  presentation: PresentationRegistry,
  fullName: string,
  params: Readonly<Record<string, string | number>> = {},
): string {
  const target = presentation.route(fullName);
  if (!target) throw new InfrastructureError(`Route bulunamadı: ${fullName}`);
  return target.path.replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
    const value = params[key];
    if (value === undefined)
      throw new InfrastructureError(`${fullName}: "${key}" parametresi eksik`);
    return encodeURIComponent(String(value));
  });
}

function assertTemplate(route: RegisteredRoute, template: string): void {
  // Modül yalnızca kendi görünüm diskini ve paylaşılan UI kütüphanesini render eder.
  if (
    !template.startsWith(`${route.owner}::`) &&
    !template.startsWith("ui::")
  ) {
    throw new InfrastructureError(
      `${route.name}: "${template}" şablonu modülün namespace'i dışında.`,
    );
  }
}

async function renderStream(
  ctx: HttpContext,
  route: RegisteredRoute,
  stream: TurboStream,
): Promise<string> {
  const target = escapeAttribute(stream.target);
  if (stream.action === "remove")
    return `<turbo-stream action="remove" target="${target}"></turbo-stream>`;
  if (!stream.template)
    throw new InfrastructureError(
      `${route.name}: "${stream.action}" Turbo Stream için şablon gerekli.`,
    );
  assertTemplate(route, stream.template);
  const html = await ctx.view.render(stream.template, {
    ...(stream.data ?? {}),
  });
  return `<turbo-stream action="${stream.action}" target="${target}"><template>${html}</template></turbo-stream>`;
}

async function send(
  ctx: HttpContext,
  route: RegisteredRoute,
  response: HttpResponse,
) {
  switch (response.kind) {
    case "view": {
      assertTemplate(route, response.template);
      ctx.response.status(response.status ?? 200);
      return ctx.view.render(response.template, { ...(response.data ?? {}) });
    }
    case "redirect": {
      // Açık yönlendirme yok: yalnızca uygulama içi mutlak yol.
      if (!response.to.startsWith("/") || response.to.startsWith("//")) {
        throw new InfrastructureError(
          `${route.name}: yalnızca uygulama içi yönlendirme yapılabilir.`,
        );
      }
      return ctx.response
        .redirect()
        .status(response.status ?? 303)
        .toPath(response.to);
    }
    case "json":
      return ctx.response.status(response.status ?? 200).json(response.body);
    case "turbo-stream": {
      const parts: string[] = [];
      for (const stream of response.streams)
        parts.push(await renderStream(ctx, route, stream));
      ctx.response
        .status(response.status ?? 200)
        .header("Content-Type", `${TURBO_STREAM}; charset=utf-8`);
      return parts.join("\n");
    }
  }
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
