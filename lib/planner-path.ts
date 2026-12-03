import { withDemoTab } from "./demo-tab";

export const DEMO_BOARD_HEADER = "X-Planner-Demo-Board";

const demoPath = /^\/demo(?:\/|$)/;
const plannerRoute = /^\/(?:api|activity|analysis|calendar|achievements|watch-link)(?:[/?#]|$)/;

export function plannerPath(path: string, demo = typeof window !== "undefined" && demoPath.test(window.location.pathname)): string {
  if (!demo) return path;
  if (path === "/" || path.startsWith("/?") || path.startsWith("/#")) {
    return `/demo${path.slice(1)}`;
  }
  const destination = plannerRoute.test(path) ? `/demo${path}` : path;
  return destination.startsWith("/demo/api/") ? withDemoTab(destination) : destination;
}
