/**
 * The asterisk on a required field's label. Fields are optional unless marked.
 * It has no dependencies because the sign-in screens use it, and importing
 * dialog-form there would pull in the date picker. aria-hidden since the
 * control itself tells assistive tech it's required.
 */
export function RequiredMark() {
  return (
    <span aria-hidden className="ml-0.5 text-error">
      *
    </span>
  )
}
