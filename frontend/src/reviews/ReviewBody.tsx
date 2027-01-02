import { formatDate } from '../lib/dates.ts'

const text = 'max-w-prose wrap-break-word whitespace-pre-line'

/** What a guest wrote and the hotel's reply. React puts both on the page as text, so markup in them stays visible and harmless. */
export function ReviewBody({ comment, reply, repliedAt }: { comment: string; reply: string | null; repliedAt: string | null }) {
  return (
    <>
      <p dir="auto" className={`mt-2 ${text}`}>
        {comment}
      </p>
      {reply !== null && (
        <div className="mt-3 border-l-4 border-navy-200 bg-navy-50 p-3 text-sm">
          <p className="font-semibold text-navy-900">
            Reply from the hotel{repliedAt && <span className="font-normal text-slate-600"> · {formatDate(repliedAt)}</span>}
          </p>
          <p dir="auto" className={`mt-1 ${text}`}>
            {reply}
          </p>
        </div>
      )}
    </>
  )
}
