import { Notice } from '../ui/controls.tsx'
import { SendingPanel, UnsurePanel } from './OrderPanels.tsx'
import { useOrder } from './useOrder.ts'

const never = () => false

/** Reminds the customer of an order whose outcome is unknown, wherever its page was left. */
export function UnfinishedOrder({ email }: { email: string }) {
  const { state, resume, discard } = useOrder(email, never)
  if (state.step === 'sending') return <SendingPanel intent={state.intent} />
  if (state.step === 'unsure') {
    return <UnsurePanel intent={state.intent} onResume={() => void resume(state.intent)} onDiscard={() => void discard(state.intent)} />
  }
  if (state.step === 'ready' && state.refusal) {
    return (
      <div role="alert">
        <Notice title="This booking was not made">The room is no longer available on these dates, not at this price, or you have fewer points than you wanted to use. You were not charged.</Notice>
      </div>
    )
  }
  return null
}
