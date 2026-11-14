import { beforeEach, describe, expect, it, vi } from "vitest";
import { scryptSync } from "node:crypto";

const state = vi.hoisted(() => ({ cookie: "", content: "" }));
vi.mock("node:fs/promises", () => ({ readFile: async () => state.content }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (state.cookie ? { value: state.cookie } : undefined),
    set: (_name: string, value: string) => {
      state.cookie = value;
    },
    delete: () => {
      state.cookie = "";
    },
  }),
}));
import { localActor, localLogin, localLogout } from "@/modules/identity/local";

describe("sesiones locales de prueba", () => {
  beforeEach(() => {
    state.cookie = "";
    state.content = JSON.stringify({
      secret: "test-secret",
      users: [
        {
          id: "user-id",
          email: "test@example.com",
          salt: "salt",
          passwordHash: scryptSync("clave", "salt", 64).toString("hex"),
        },
      ],
    });
  });
  it("verifica credenciales, detecta alteraciones y cierra sesión", async () => {
    expect(await localLogin("TEST@example.com", "incorrecta")).toBe(false);
    expect(await localActor()).toBeNull();
    expect(await localLogin("TEST@example.com", "clave")).toBe(true);
    expect(await localActor()).toEqual({
      id: "user-id",
      email: "test@example.com",
    });
    const valid = state.cookie;
    state.cookie = valid + "x";
    expect(await localActor()).toBeNull();
    state.cookie = valid;
    const data = JSON.parse(state.content);
    data.users[0].passwordHash = "changed";
    state.content = JSON.stringify(data);
    expect(await localActor()).toBeNull();
    await localLogout();
    expect(state.cookie).toBe("");
  });
});
