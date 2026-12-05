/** React Router handles route links; direct browser URLs need the hosting prefix. */
export const appBase = import.meta.env.BASE_URL || "/";
export const appPath = (path = "") => appBase + path.replace(/^\/+/, "");
export const appRoute = (pathname: string) => appBase !== "/" && pathname.startsWith(appBase)
  ? "/" + pathname.slice(appBase.length) : pathname;
