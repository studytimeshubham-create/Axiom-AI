import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Mic, MicOff, Send, Sparkles, Square, Volume2, VolumeX, X } from 'lucide-react';
import type {
  TtsSynthesizeResult,
  VoiceProposedAction,
  VoiceTurnResponse,
} from '@axiom/shared/ipc';
import { useUiStore } from '../../store/uiStore';
import { VoiceConfirmationCard } from './VoiceConfirmationCard';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  meta?: string;
}

const QUICK_PROMPTS = [
  'Aaj ke total sales kitne hue?',
  'Ramesh pe kitna udhar hai?',
  'Sharmaji ka khata dekhao',
  'Low stock items dekhao',
  'Ramesh ke khate me 500 jama karo',
];

function playTtsOutput(tts: TtsSynthesizeResult | null, muted: boolean): void {
  if (!tts || muted) return;
  if (tts.audioBase64 && tts.mimeType) {
    const audio = new Audio(`data:${tts.mimeType};base64,${tts.audioBase64}`);
    void audio.play().catch(() => {});
  } else if (tts.providerUsed === 'web_speech' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(tts.text);
    utter.lang = tts.lang;
    window.speechSynthesis.speak(utter);
  }
}

export function VoiceSideSheet() {
  const queryClient = useQueryClient();
  const { activeRoute, voiceSheetOpen, setVoiceSheetOpen, navigateFromVoice } = useUiStore();

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Namaste! Speak in Hindi, Gujarati, Hinglish, or English — ask sales/udhar questions, jump to any party Khata, or say "Ramesh ke khate me 500 jama karo".',
    },
  ]);
  const [textInput, setTextInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [pendingAction, setPendingAction] = useState<VoiceProposedAction | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pendingAction]);

  const submitMutation = useMutation({
    mutationFn: (payload: {
      audioBase64?: string;
      audioMimeType?: string;
      textTranscript?: string;
    }) =>
      window.axiom.voice.submit({
        ...payload,
        activeRoute,
        speakReply: !muted,
      }),
    onSuccess: (res: VoiceTurnResponse) => {
      setMessages((prev) => [
        ...prev,
        ...(res.transcript
          ? [{ id: `u-${Date.now()}`, role: 'user' as const, text: res.transcript }]
          : []),
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant' as const,
          text: res.replyText,
          meta: `${res.providerUsed} • ${res.latencyMs}ms • ${res.detectedLanguage}`,
        },
      ]);

      if (res.proposedAction) {
        setPendingAction(res.proposedAction);
      } else {
        setPendingAction(null);
      }

      if (res.navigationAction) {
        navigateFromVoice(res.navigationAction.route, {
          partyId: res.navigationAction.partyId,
          searchQuery: res.navigationAction.searchQuery,
          openNewBill: res.navigationAction.openNewBill,
        });
      }

      playTtsOutput(res.tts, muted);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Voice command failed',
        },
      ]);
    },
  });

  const commitMutation = useMutation({
    mutationFn: (input: Parameters<typeof window.axiom.voice.commitConfirmedAction>[0]) =>
      window.axiom.voice.commitConfirmedAction(input),
    onSuccess: (res) => {
      setPendingAction(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `c-${Date.now()}`,
          role: 'assistant',
          text: res.replyText,
          meta: 'Confirmed & saved to double-entry ledger',
        },
      ]);
      void queryClient.invalidateQueries();
      if (res.navigationAction) {
        navigateFromVoice(res.navigationAction.route, {
          partyId: res.navigationAction.partyId,
          openNewBill: res.navigationAction.openNewBill,
        });
      }
      playTtsOutput(res.tts, muted);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `ce-${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Could not save entry',
        },
      ]);
    },
  });

  const handleSendText = (overrideText?: string) => {
    const q = (overrideText ?? textInput).trim();
    if (!q || submitMutation.isPending) return;
    if (!overrideText) setTextInput('');
    submitMutation.mutate({ textTranscript: q });
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const arrayBuf = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]!);
        }
        const audioBase64 = btoa(binary);
        submitMutation.mutate({ audioBase64, audioMimeType: mimeType });
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `mic-err-${Date.now()}`,
          role: 'error',
          text:
            err instanceof Error
              ? `Microphone unavailable: ${err.message}. You can type your Hindi/Gujarati/Hinglish command below.`
              : 'Microphone unavailable. Type your command below.',
        },
      ]);
    }
  };

  if (!voiceSheetOpen) return null;

  const statusText = isRecording
    ? 'Listening... click Stop when done'
    : submitMutation.isPending
      ? 'Thinking & querying local SQLite...'
      : 'Ready • Ctrl+Space';

  return (
    <aside
      aria-label="Axiom AI Multilingual Voice Assistant"
      className="fixed top-0 right-0 z-40 flex h-full w-full max-w-md flex-col border-l border-outline-variant bg-surface-container-low shadow-2xl"
    >
      {/* Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-outline-variant px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-primary text-on-primary">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-on-surface">Axiom Voice Assistant</div>
            <div className="text-[11px] text-on-surface-variant">{statusText}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'Unmute TTS replies' : 'Mute TTS replies'}
            className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-high"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4 text-primary" />}
          </button>
          <button
            type="button"
            onClick={() => setVoiceSheetOpen(false)}
            aria-label="Close voice assistant"
            className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Transcript & Confirmation Feed */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                m.role === 'user'
                  ? 'bg-primary text-on-primary'
                  : m.role === 'error'
                    ? 'bg-error-container text-on-error-container'
                    : 'border border-outline-variant bg-surface-container-lowest text-on-surface'
              }`}
            >
              {m.text}
            </div>
            {m.meta && (
              <span className="mt-1 px-1 text-[10px] text-on-surface-variant">{m.meta}</span>
            )}
          </div>
        ))}

        {pendingAction && (
          <VoiceConfirmationCard
            action={pendingAction}
            isSubmitting={commitMutation.isPending}
            onCancel={(token) => {
              void window.axiom.voice.cancelProposedAction(token);
              setPendingAction(null);
              setMessages((prev) => [
                ...prev,
                {
                  id: `x-${Date.now()}`,
                  role: 'assistant',
                  text: 'Cancelled. No changes were saved to your books.',
                },
              ]);
            }}
            onConfirmPayment={(p) =>
              commitMutation.mutate({
                confirmationToken: p.confirmationToken,
                speakReply: !muted,
                editedPayment: {
                  partyId: p.partyId,
                  direction: p.direction,
                  amountPaise: p.amountPaise,
                  mode: p.mode,
                  notes: p.notes,
                },
              })
            }
            onConfirmInvoiceDraft={(d) =>
              commitMutation.mutate({
                confirmationToken: d.confirmationToken,
                speakReply: !muted,
                editedInvoiceDraft: {
                  partyId: d.partyId,
                  docType: d.docType,
                  notes: d.notes,
                },
              })
            }
          />
        )}
      </div>

      {/* Quick Hinglish / Hindi / Gujarati Chips */}
      <div className="border-t border-outline-variant px-4 py-2.5">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={submitMutation.isPending}
              onClick={() => handleSendText(prompt)}
              className="shrink-0 rounded-full border border-outline-variant bg-surface-container px-2.5 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-container-high"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Push-to-Talk Mic + Text Command Input */}
      <div className="border-t border-outline-variant bg-surface p-4 space-y-3">
        <div className="flex items-center justify-center">
          <button
            type="button"
            disabled={submitMutation.isPending}
            onClick={() => void toggleRecording()}
            className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold shadow-sm transition-all ${
              isRecording
                ? 'bg-error text-on-error animate-pulse'
                : 'bg-primary text-on-primary hover:opacity-90'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop &amp; Send Voice</span>
              </>
            ) : submitMutation.isPending ? (
              <>
                <MicOff className="h-4 w-4" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                <span>Speak (Hindi / Gujarati / Hinglish)</span>
              </>
            )}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendText();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Or type in Hindi, Gujarati, Hinglish..."
            className="flex-1 rounded-full border border-outline-variant bg-surface-container-lowest px-4 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || submitMutation.isPending}
            aria-label="Send command"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary hover:opacity-90 disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
