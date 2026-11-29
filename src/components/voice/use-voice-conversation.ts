"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AudioLevelMeter } from "@/lib/voice/audio-level";
import { ConversationController, type ControllerDeps } from "@/lib/voice/conversation-controller";
import { GeminiLiveEngine } from "@/lib/voice/gemini-live-engine";
import { GptLiveEngine } from "@/lib/voice/gpt-live-engine";
import { SimulatedEngine } from "@/lib/voice/simulated-engine";

let sharedAudioContext: AudioContext | null = null;
function audioContext() {
  sharedAudioContext ??= new AudioContext();
  return sharedAudioContext;
}

export type VoiceMode = "openai" | "gemini" | "demo";

function browserDeps(mode: VoiceMode): ControllerDeps {
  let audioEl: HTMLAudioElement | null = null;
  return {
    createEngine: () =>
      mode === "openai" ? new GptLiveEngine() : mode === "gemini" ? new GeminiLiveEngine({ audioContext: audioContext() }) : new SimulatedEngine(),
    getMicrophone: async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new TypeError("mediaDevices unavailable");
      return navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    },
    fetch: (...args) => fetch(...args),
    playRemoteAudio: (stream) => {
      audioEl ??= Object.assign(new Audio(), { autoplay: true });
      audioEl.setAttribute("playsinline", "");
      audioEl.srcObject = stream;
      void audioEl.play().catch(() => {});
      return () => {
        if (audioEl) audioEl.srcObject = null;
      };
    },
    meter: (stream, onLevel) => {
      const m = new AudioLevelMeter(stream, onLevel, audioContext());
      return () => m.stop();
    },
    sendBeacon: (url, body) => navigator.sendBeacon(url, new Blob([body], { type: "application/json" })),
  };
}

/** React binding for one voice conversation. Remount (change `mode`) to get a fresh controller. */
export function useVoiceConversation(mode: VoiceMode) {
  const [controller] = useState(() => new ConversationController(browserDeps(mode), mode === "demo"));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useEffect(() => {
    controller.revive();
    controller.setOnline(navigator.onLine);
    const online = () => controller.setOnline(true);
    const offline = () => controller.setOnline(false);
    const hide = () => controller.onPageHide();
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", hide);
      controller.dispose();
    };
  }, [controller]);

  const start = useCallback(() => {
    // Create/resume audio inside the click handler so iOS Safari allows playback and metering.
    try {
      void audioContext().resume();
    } catch {
      /* Web Audio unavailable: levels stay at 0, conversation still works */
    }
    void controller.start();
  }, [controller]);

  return {
    ...snapshot,
    start,
    end: useCallback(() => void controller.end("user_ended"), [controller]),
    toggleMute: useCallback(() => controller.setMuted(!controller.getSnapshot().muted), [controller]),
    sendText: useCallback((t: string) => controller.sendText(t), [controller]),
  };
}
