import { fetchRemoteEnvironmentDescriptor } from "@t3tools/client-runtime/environment";
import { resolveRemoteWebSocketConnectionUrl } from "@t3tools/client-runtime/authorization";
import {
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_VERSION,
} from "@t3tools/contracts/environment";
import { WsRpcGroup } from "@t3tools/contracts/rpc";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { initializeGT } from "gt-i18n";

// Shared T3 code throws when it words an error or label before this has run.
void initializeGT({ defaultLocale: "en" });

const makeClient = RpcClient.make(WsRpcGroup);
export type Client = Effect.Success<typeof makeClient>;

/** Opens one socket, which lives in the caller's scope and never reopens itself. */
export const openSession = Effect.fn("bunkertui.openSession")(function* (
  origin: string,
  token: string,
) {
  const descriptor = yield* fetchRemoteEnvironmentDescriptor({ httpBaseUrl: origin });
  // Servers shipped before negotiation use protocol 1.
  const serverProtocol = descriptor.orchestrationProtocolVersion ?? 1;
  if (serverProtocol !== ORCHESTRATION_PROTOCOL_VERSION) {
    return yield* Effect.fail(
      new Error(
        `${descriptor.label} speaks protocol ${serverProtocol}, but this client needs ${ORCHESTRATION_PROTOCOL_VERSION}. Update the older of the two.`,
      ),
    );
  }
  const socketUrl = new URL(
    yield* resolveRemoteWebSocketConnectionUrl({
      httpBaseUrl: origin,
      wsBaseUrl: origin.replace(/^http/, "ws"),
      bearerToken: token,
    }),
  );
  socketUrl.searchParams.set(
    ORCHESTRATION_PROTOCOL_QUERY_PARAM,
    String(ORCHESTRATION_PROTOCOL_VERSION),
  );
  // Built into the caller's scope: `Effect.provide` would close the socket on return.
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket({
      // A ticket opens one socket, so a reconnect has to start over with a new one.
      retryPolicy: Schedule.recurs(0),
      pingTimeout: "15 seconds",
    }).pipe(
      Layer.provide(Socket.layerWebSocket(socketUrl.toString(), { openTimeout: "15 seconds" })),
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
    ),
  );
  const client = yield* makeClient.pipe(Effect.provideContext(protocol));
  return { client, label: descriptor.label };
});

export function errorMessage(cause: Cause.Cause<unknown>): string {
  const error = Cause.squash(cause);
  const tag =
    typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "";
  if (tag === "RpcClientError") return "The connection to the server was lost.";
  if (tag === "SchemaError") return "The server sent data this client cannot read.";
  const message = error instanceof Error ? error.message.trim() : "";
  return message || "The server could not be reached or gave an unexpected answer.";
}
