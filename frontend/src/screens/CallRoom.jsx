import { useEffect, useMemo, useState } from 'react'
import { POLICY } from '../api/mock/verificationEngine.js'
import { ChallengeSheet } from '../components/ChallengeSheet.jsx'
import { FreezeBand } from '../components/FreezeBand.jsx'
import { AegisTile, ParticipantTile } from '../components/ParticipantTile.jsx'
import { PaymentPlaceholder, PaymentTicket } from '../components/PaymentTicket.jsx'
import { PresenterDock } from '../components/PresenterDock.jsx'
import { ConnectionBanner, ErrorPanel } from '../components/StatusBanners.jsx'
import { TranscriptPanel } from '../components/TranscriptPanel.jsx'
import { evidenceHref } from '../lib/routes.js'
import { participantStatus, paymentStatus, requesterId } from '../state/sessionReducer.js'

const ROLE = (label = '') => (label.match(/\((.*?)\)/)?.[1] ?? 'Participant')

export function CallRoom({ session, config, onBack }) {
  const { state, actions, api } = session
  const [answer, setAnswer] = useState('')
  const [presenter, setPresenter] = useState(config.presenter)
  const [, tick] = useState(0)

  useEffect(() => { setAnswer('') }, [state.challenge?.challenge_id])
  useEffect(() => {
    const onKey = (e) => { if ((e.key === 'p' || e.key === 'P') && !/input|textarea/i.test(e.target.tagName)) setPresenter((v) => !v) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(id) }, [])

  const status = paymentStatus(state)
  // Every payment state change brings the band into view: the freeze must never be off-screen.
  useEffect(() => { if (status && status !== 'PENDING' && status !== 'CHALLENGING') window.scrollTo({ top: 0, behavior: 'smooth' }) }, [status])
  const reqId = requesterId(state)
  const requesterLabel = reqId ? state.participants[reqId]?.speaker_label : null
  const steps = POLICY[state.risk?.level] ?? POLICY.critical
  const stepIndex = state.verification?.challenge_step ?? 0
  const connecting = state.phase === 'starting' || state.phase === 'connecting'

  const autoVerifyAt = useMemo(() => {
    if (status !== 'HELD' || !(config.autoVerifyMs >= 0)) return null
    return Date.now() + config.autoVerifyMs / (api.mode === 'mock' ? config.speed : 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, state.riskHistory.length])

  const speakingIds = new Set(Object.keys(state.interim))
  if (state.lastSpeech && Date.now() - state.lastSpeech.at < 2500) speakingIds.add(state.lastSpeech.speaker_id)

  const aegisMode = connecting ? 'connecting' : status === 'PENDING' ? 'pending' : status ?? 'listening'
  const frame = { HELD: 'motion-safe:animate-frame shadow-[inset_0_0_0_6px_#D7263D]', CHALLENGING: 'motion-safe:animate-frame shadow-[inset_0_0_0_6px_#D7263D]', BLOCKED: 'shadow-[inset_0_0_0_6px_#8E1324]', RELEASED: 'shadow-[inset_0_0_0_6px_#2FA866]', VERIFIED: 'shadow-[inset_0_0_0_6px_#2FA866]' }[status] ?? ''

  if (state.phase === 'error') {
    return <ErrorPanel title="Couldn't join the call" message={`${state.error?.message ?? 'Something went wrong.'} Check the connection and try again.`} onRetry={actions.restart} onBack={onBack} />
  }

  const participants = Object.values(state.participants)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`pointer-events-none fixed inset-0 z-30 ${frame}`} aria-hidden />
      <ConnectionBanner connection={state.connection} onReconnect={actions.reconnectNow} />
      <FreezeBand
        status={status === 'PENDING' ? null : status}
        instruction={state.instruction}
        risk={state.risk}
        requesterLabel={requesterLabel}
        verifiedProof={state.verifiedProof}
        challenge={state.challenge ? { ...state.challenge, stepIndex } : null}
        totalSteps={steps.length}
        releaseRefused={state.releaseRefused}
        autoVerifyAt={autoVerifyAt}
        onBeginVerification={actions.beginVerification}
        pending={state.pending}
        actionError={state.actionError}
      />

      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-5 p-5 lg:grid-cols-[1fr_400px]">
        <div className="flex min-h-0 flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="tiles">
            {participants.map((p) => (
              <ParticipantTile key={p.speaker_id} label={p.speaker_label} role={ROLE(p.speaker_label)} isHost={p.speaker_id === state.hostSpeakerId} status={participantStatus(state, p.speaker_id)} speaking={speakingIds.has(p.speaker_id)} />
            ))}
            <AegisTile mode={aegisMode} />
          </div>
          <TranscriptPanel transcript={state.transcript} interim={state.interim} annotations={state.annotations} sourceEventId={state.instruction?.source_event_id} connecting={connecting} />
        </div>

        <aside className="flex flex-col gap-4">
          {state.instruction ? (
            <PaymentTicket instruction={state.instruction} risk={state.risk} riskHistory={state.riskHistory} status={status} requesterLabel={requesterLabel} />
          ) : (
            <PaymentPlaceholder connecting={connecting} />
          )}
          {state.flagged.length > 0 && (
            <p className="rounded-xl bg-guard/10 px-4 py-3 text-sm text-guard ring-1 ring-guard/40">
              Someone on the call tried to give Aegis an instruction. It was ignored: what people say is treated as information, never as a command.
            </p>
          )}
          {(status === 'RELEASED' || status === 'BLOCKED' || state.callEnded) && (
            <a href={evidenceHref(state.scenarioId)} className="rounded-xl bg-ink-3 px-4 py-3 text-center font-semibold ring-1 ring-ink-line hover:bg-ink-2" data-testid="open-evidence">
              Open the evidence report
            </a>
          )}
        </aside>
      </main>

      <ChallengeSheet
        challenge={state.challenge}
        steps={steps}
        stepIndex={stepIndex}
        requesterLabel={requesterLabel}
        answer={answer}
        onAnswerChange={setAnswer}
        onSubmit={(a) => actions.submitAnswer(a)}
        pending={state.pending}
        feedback={state.feedback}
        actionError={state.actionError}
      />
      <PresenterDock open={presenter} onClose={() => setPresenter(false)} challenge={state.challenge} onFill={setAnswer} onDrop={actions.simulateDrop} onRestart={actions.restart} mode={api.mode} />
    </div>
  )
}
