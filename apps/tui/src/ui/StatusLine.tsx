import type { ConnectionStatus, ModelChoice, ProjectSummary } from "../backend/types.ts";
import { sanitizeLine } from "./sanitize.ts";
import { color } from "./theme.ts";

export function StatusLine(props: {
  project: ProjectSummary | null;
  model: ModelChoice | null;
  connection: ConnectionStatus;
}) {
  const { connection } = props;
  const place = [props.project?.title ?? "no project", props.model?.label ?? "no model"];
  const [tint, status] =
    connection.phase === "connected"
      ? [color.muted, connection.serverLabel]
      : connection.phase === "connecting"
        ? [color.warning, "connecting…"]
        : [color.error, "disconnected"];
  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      paddingLeft={2}
      paddingRight={2}
      height={1}
      flexShrink={0}
    >
      <text fg={color.muted} wrapMode="none" truncate flexShrink={1}>
        {place.map(sanitizeLine).join(" · ")}
      </text>
      <text fg={tint} wrapMode="none" truncate marginLeft={2} flexShrink={0} maxWidth="50%">
        {`● ${sanitizeLine(status)}`}
      </text>
    </box>
  );
}
