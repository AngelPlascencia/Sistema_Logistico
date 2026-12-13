import { configureClient, req, HttpError } from "./api/client";
import { state } from "./state";
import type { User } from "./types";
export function authorizationScope(user: User | null) {
  return JSON.stringify(
    user
      ? {
          role: user.role,
          simplified: !!user.simplified,
          operation: user.operation_code ?? null,
          permissions: [...(user.permissions ?? [])].sort(),
        }
      : null,
  );
}
function rememberIdentity(user: User) {
  sessionStorage.setItem("alfaro_identity", JSON.stringify(user));
  return user;
}
function offlineIdentity(): User | null {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    if (!payload.exp || payload.exp * 1000 <= Date.now()) return null;
    const user = JSON.parse(
      sessionStorage.getItem("alfaro_identity") ?? "null",
    );
    return user?.active && user.username === payload.sub ? user : null;
  } catch {
    return null;
  }
}
let token = sessionStorage.getItem("alfaro_token") ?? "";
configureClient(() => ({
  token,
  username: state.currentUser?.username ?? null,
  databaseEpoch: state.currentUser?.database_epoch ?? "0",
  scope: authorizationScope(state.currentUser),
}));
export async function authenticate(
  username: string,
  password: string,
): Promise<User> {
  const result = await req<
    User & {
      access_token: string;
    }
  >("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  token = result.access_token;
  sessionStorage.setItem("alfaro_token", token);
  return rememberIdentity({
    database_epoch: result.database_epoch,
    username: result.username,
    role: result.role,
    active: true,
    simplified: result.simplified,
    operation_code: result.operation_code,
    operation_name: result.operation_name,
    permissions: result.permissions,
  });
}
export async function restoreIdentity(): Promise<User | null> {
  if (!token) return null;
  try {
    return rememberIdentity(await req<User>("/auth/me"));
  } catch (error) {
    if (
      !(error instanceof HttpError) ||
      [502, 503, 504].includes(error.status)
    ) {
      const local = offlineIdentity();
      if (local) return local;
    }
    clearIdentity();
    return null;
  }
}
export function clearIdentity(): void {
  token = "";
  state.currentUser = null;
  sessionStorage.removeItem("alfaro_token");
  sessionStorage.removeItem("alfaro_identity");
}
