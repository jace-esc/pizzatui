import type { ProjectSummary } from "../backend/types.ts";

const withSlash = (path: string) => (path.endsWith("/") ? path : `${path}/`);

/** The deepest project that is, or contains, the directory. */
export function projectForPath(
  projects: ReadonlyArray<ProjectSummary>,
  cwd: string,
): ProjectSummary | null {
  let best: ProjectSummary | null = null;
  for (const project of projects) {
    if (!project.path || !withSlash(cwd).startsWith(withSlash(project.path))) continue;
    if (!best || project.path.length > best.path.length) best = project;
  }
  return best;
}
