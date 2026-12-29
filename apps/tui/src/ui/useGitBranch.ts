import { useEffect, useState } from "react";

/** The branch checked out in a folder, or null when there is none or the folder is not here. */
export function useGitBranch(folder: string | null): string | null {
  const [found, setFound] = useState<{ folder: string; branch: string } | null>(null);
  useEffect(() => {
    if (folder === null) return;
    let current = true;
    const read = async () => {
      const git = Bun.spawn(["git", "-C", folder, "branch", "--show-current"], {
        stdin: "ignore",
        stderr: "ignore",
      });
      const branch = (await new Response(git.stdout).text()).trim();
      if (current) setFound({ folder, branch });
    };
    // Without git, or with a project on another machine, the screen just leaves the branch out.
    read().catch(() => {});
    return () => {
      current = false;
    };
  }, [folder]);
  return found?.folder === folder && found?.branch ? found.branch : null;
}
