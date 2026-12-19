"use client";

import {
  LiveKitRoom,
  RoomAudioRenderer,
  useAudioPlayback,
  useConnectionState,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  useTrackVolume,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason, MediaDeviceFailure, RoomEvent, Track } from "livekit-client";
import { Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Notice } from "@/hooks/useCallController";
import { PEER_JOIN_TIMEOUT_MS } from "@/lib/config";
import type { CallEndReason, CallTokenResponse } from "@/lib/types";
import { AudioActivity } from "./AudioActivity";
import { CallControls } from "./CallControls";
import { StatusDot } from "./ui";

interface Props {
  token: CallTokenResponse | null;
  peerPublicId: string;
  ending: boolean;
  onEnd: (reason: CallEndReason) => void;
  onNotice: (n: Notice) => void;
}

/** Owns the LiveKit room connection for an accepted call. Audio only. */
export function ActiveCall({ token, peerPublicId, ending, onEnd, onNotice }: Props) {
  const [micFailed, setMicFailed] = useState(false);
  const endedRef = useRef(false);

  const end = useCallback(
    (reason: CallEndReason) => {
      if (endedRef.current) return;
      endedRef.current = true;
      onEnd(reason);
    },
    [onEnd],
  );

  if (!token) {
    return <CallShell peerPublicId={peerPublicId} status="Connecting" tone="warn" onEnd={() => end("hangup")} ending={ending} />;
  }

  return (
    <LiveKitRoom
      serverUrl={token.serverUrl}
      token={token.token}
      connect
      audio={{ echoCancellation: true, noiseSuppression: true, autoGainControl: true }}
      video={false}
      options={{ adaptiveStream: false, dynacast: false, disconnectOnPageLeave: true }}
      onMediaDeviceFailure={(failure?: MediaDeviceFailure) => {
        setMicFailed(true);
        onNotice({
          tone: "error",
          text:
            failure === MediaDeviceFailure.PermissionDenied
              ? "Microphone access is blocked, so the other person can't hear you. Allow it in your browser's site settings."
              : "Your microphone isn't available, so the other person can't hear you.",
        });
      }}
      onError={(err) => {
        console.error("[blink] LiveKit error", err);
        onNotice({ tone: "error", text: "We couldn't connect the voice channel. Please try again." });
        end("livekit_failed");
      }}
      onDisconnected={(reason?: DisconnectReason) => {
        // Client-initiated disconnects happen when we hang up or unmount.
        if (reason === DisconnectReason.CLIENT_INITIATED) return;
        end(reason === DisconnectReason.ROOM_DELETED ? "hangup" : "disconnected");
      }}
    >
      <RoomAudioRenderer />
      <InCall peerPublicId={peerPublicId} ending={ending} micFailed={micFailed} onEnd={end} />
    </LiveKitRoom>
  );
}

function InCall({
  peerPublicId,
  ending,
  micFailed,
  onEnd,
}: {
  peerPublicId: string;
  ending: boolean;
  micFailed: boolean;
  onEnd: (reason: CallEndReason) => void;
}) {
  const room = useRoomContext();
  const state = useConnectionState();
  const remotes = useRemoteParticipants();
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const { canPlayAudio, startAudio } = useAudioPlayback(room);
  const micTracks = useTracks([Track.Source.Microphone]);
  const remoteRef = micTracks.find((t) => !t.participant.isLocal);
  const localRef = micTracks.find((t) => t.participant.isLocal);
  const remoteLevel = useTrackVolume(remoteRef);
  const localLevel = useTrackVolume(localRef);
  const startedAt = useRef<number | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const peerSeen = useRef(false);

  const peerPresent = remotes.length > 0;

  // Start the timer once both people are in the room.
  useEffect(() => {
    if (peerPresent) peerSeen.current = true;
    if (peerPresent && state === ConnectionState.Connected && startedAt.current === null) startedAt.current = Date.now();
  }, [peerPresent, state]);

  useEffect(() => {
    const id = setInterval(() => {
      if (startedAt.current !== null) setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, []);

  // The other participant left the room (closed tab, crash, network loss past LiveKit's own reconnection).
  useEffect(() => {
    const onLeft = () => {
      if (room.remoteParticipants.size === 0) onEnd("peer_left");
    };
    room.on(RoomEvent.ParticipantDisconnected, onLeft);
    return () => {
      room.off(RoomEvent.ParticipantDisconnected, onLeft);
    };
  }, [room, onEnd]);

  // The other participant never joined.
  useEffect(() => {
    if (state !== ConnectionState.Connected || peerPresent) return;
    const t = setTimeout(() => {
      if (!peerSeen.current) onEnd("no_peer");
    }, PEER_JOIN_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [state, peerPresent, onEnd]);

  let status = "Connecting";
  let tone: "online" | "warn" | "offline" = "warn";
  if (state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting) {
    status = "Reconnecting";
  } else if (state === ConnectionState.Connected) {
    if (peerPresent) {
      status = "Connected";
      tone = "online";
    } else {
      status = `Waiting for ${peerPublicId}`;
    }
  } else if (state === ConnectionState.Disconnected) {
    status = "Disconnected";
    tone = "offline";
  }

  const duration =
    elapsed === null ? undefined : `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <CallShell
      peerPublicId={peerPublicId}
      status={status}
      tone={tone}
      duration={duration}
      onEnd={() => onEnd("hangup")}
      ending={ending}
    >
      <div className="flex items-center justify-between rounded-md border border-line bg-bg px-3 py-2">
        <div className="flex items-center gap-3">
          <AudioActivity level={remoteLevel} label={`${peerPublicId} audio level`} />
          <span className="text-xs text-muted">{peerPublicId}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted">You</span>
          <AudioActivity level={localLevel} muted={!isMicrophoneEnabled} label="Your audio level" />
        </div>
      </div>
      {!canPlayAudio && (
        <button
          type="button"
          onClick={() => void startAudio()}
          className="flex items-center justify-center gap-2 rounded-md border border-accent/40 px-3 py-2 text-sm font-medium text-accent hover:bg-accent/10"
        >
          <Volume2 className="size-4" aria-hidden /> Tap to enable audio
        </button>
      )}
      <CallControls
        micEnabled={isMicrophoneEnabled}
        micDisabled={micFailed || state !== ConnectionState.Connected}
        onToggleMic={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => undefined)}
        onEnd={() => onEnd("hangup")}
        ending={ending}
      />
    </CallShell>
  );
}

function CallShell({
  peerPublicId,
  status,
  tone,
  duration,
  onEnd,
  ending,
  children,
}: {
  peerPublicId: string;
  status: string;
  tone: "online" | "warn" | "offline";
  duration?: string;
  onEnd: () => void;
  ending: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between">
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-muted" aria-live="polite">
            <StatusDot tone={tone} />
            {status}
          </span>
          <span className="font-mono text-2xl font-medium tracking-[0.12em] text-fg tabular-nums">{peerPublicId}</span>
        </div>
        <span className="font-mono text-sm text-muted tabular-nums" aria-label="Call duration">
          {duration ?? "--:--"}
        </span>
      </div>
      {children ?? <CallControls micEnabled micDisabled onToggleMic={() => undefined} onEnd={onEnd} ending={ending} />}
    </div>
  );
}
