import type { CopilotArtifact, CopilotSseEvent, LlmProvider } from '../contracts';
import type { EvalObservation, EvalToolStatus } from './types';

/** Collecte des événements d'un tour de chat et compte des appels au fournisseur. */

export interface EvalCollector {
  emit(event: CopilotSseEvent): void;
  observation(doneReason: EvalObservation['doneReason'], durationMs: number, providerCalls: number): EvalObservation;
}

export function createCollector(): EvalCollector {
  let text = '';
  const artifacts: CopilotArtifact[] = [];
  const events: CopilotSseEvent[] = [];
  const toolStatuses: EvalToolStatus[] = [];
  let errorCode: string | undefined;

  return {
    emit(event) {
      events.push(event);
      if (event.type === 'text_delta') text += event.text;
      else if (event.type === 'artifact') artifacts.push(event.artifact);
      else if (event.type === 'error') errorCode = event.code;
      else if (event.type === 'tool_status' && event.status !== 'started') {
        toolStatuses.push({ tool: event.tool, status: event.status });
      }
    },
    observation(doneReason, durationMs, providerCalls) {
      return {
        text,
        artifacts: [...artifacts],
        events: [...events],
        toolStatuses: [...toolStatuses],
        doneReason,
        ...(errorCode ? { errorCode } : {}),
        durationMs,
        providerCalls
      };
    }
  };
}

/** Enveloppe un fournisseur pour compter ses appels (relances comprises). */
export function countingProvider(provider: LlmProvider): { provider: LlmProvider; calls(): number } {
  let calls = 0;
  return {
    provider: {
      id: provider.id,
      runTurn(request, onTextDelta, signal) {
        calls += 1;
        return provider.runTurn(request, onTextDelta, signal);
      }
    },
    calls: () => calls
  };
}
