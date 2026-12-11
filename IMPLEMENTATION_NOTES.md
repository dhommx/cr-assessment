# Implementation Notes

> Fill this in as part of your submission. 1–2 pages, bullet points are fine. Delete these
> instructions before submitting.

## 1. What I changed
<!-- Grouped by task: bugs fixed and features implemented (component + template). -->
Task 1 – Comparison Logic and Permissions
- Fixed the comparison logic between baseline and proposed items to ensure that all relevant features are compared, including quantity, unit price, and description (previously only the unit price was compared).
- Fixed the permission logic. Previously, the application checked only the CR status. I implemented permission-based checks to ensure that read-only users cannot approve or reject Change Requests.

Task 2 – Filtering and List Updates
- Improved the filter bar to allow users to select the Change Requests they want to view. Selecting ALL displays every Change Request.
- Added a "no matches" message when no Change Requests match the selected status, with a "Show all" button to clear the filter.
- Implemented updateRow() to update the relevant CR in the list without reloading the entire list.

Task 3 – Change Request Details and Approval Workflow
- Enhanced the comparison display so that users can see not only whether differences exist between Change Requests, but also a description of the specific differences.
- Sorted the timeline entries chronologically, from oldest to newest.
- Implemented a shared function for both approval and rejection processes to reduce code duplication and handle status updates consistently.
- Added rejection reason validation to prevent users from submitting empty or whitespace-only reasons.

Task 4 – Role-Based Access and UI States
- Ensured that read-only users can view Change Request details but cannot approve or reject them: the Approve button is disabled and the Reject form is hidden.
- Added explanatory messages to clarify why certain actions are unavailable based on user permissions.
- Improved UI state handling to display appropriate states, such as pending and loading, instead of leaving blank screens.

Task 5 – Testing
- Added tests to verify the implemented features and ensure that the application behaves as expected.

Extra fix (found while testing)
- Fixed a bug where selecting a different Change Request ID did not load the newly selected request because the component only loaded the initial CR (CR-1).
- Updated the component to reload the data whenever the selected CR ID changes.
-

## 2. Component & state model
<!-- The screens, the view-state each component exposes, and how data flows from the mock API into the
template. -->
Screens
- AppComponent is the shell: it holds the "Acting as" user switcher and the selected CR id, and shows the list and the detail side by side.
- CrListComponent shows all Change Requests in a table with a status filter.
- CrDetailComponent shows one Change Request: the line-item diff, totals, the audit timeline, and the Approve/Reject actions.

View-state
- Both components use ViewState<T> (idle, loading, loaded, empty, error, plus data and error). The template shows exactly one block for each status, so the user never sees a blank screen.
- The list has state (ViewState<CrSummary[]>) and statusFilter. visibleRows is a getter calculated from them, so the filtered rows are never stored separately.
- The detail has state (ViewState<CrDetail>), submitting (a decision is in progress, so the buttons are disabled), actionError (the last approve/reject failed), and rejectControl (the reject reason, a FormControl with a validator).
- Values derived from the data are getters, not stored copies: timeline, diff, canApprove/canReject, actionsUnavailableReason. This keeps them in sync with the loaded data automatically.

Data flow
- Each component calls CrApiService (a Promise-based mock with latency and failures) for the current user from SessionService.
- When the response arrives, state becomes loaded, empty or error, and Angular re-renders the template.
- Clicking a row emits (select) to the shell. The shell updates selectedId, which goes down to the detail as [id]. ngOnChanges reloads the detail and ignores any older response that arrives late.
- After approve/reject, the detail emits (changed) with the updated CR. The shell passes it to list.updateRow(), so the row's status updates without reloading the list.
- Switching user re-creates both components, so they reload with the new user's permissions.
- In short: data goes down through inputs, and events go up through outputs. The two components never talk to each other directly.

## 3. Invariants I keep
<!-- Which properties the UI guarantees, and where in the component/template each is enforced. -->

| Invariant | How / where |
|---|---|
| Only a user with approve permission can approve or reject, and only while the CR is PENDING_APPROVAL | `canDecide` getter in `cr-detail.component.ts` (status + `canApprovePolicy`). The template uses it for `[disabled]` on Approve and `*ngIf="canReject"` on the Reject form, and `approve()` / `reject()` also return early if it is false |
| A decision cannot be submitted twice | `submitting` flag: both buttons are disabled while it is true, and `approve()` / `reject()` return early if it is set |
| A rejection always has a real reason | `requiredReason` validator trims the value, so empty or whitespace-only reasons are invalid; `reject()` marks the field as touched and stops if the control is invalid |
| The screen is never blank | `ViewState` status in both components; the templates show exactly one block per status (loading, loaded, empty, error, and the list's no-match message) |
| The detail always shows the currently selected CR | `ngOnChanges` reloads when `id` changes; `load()` ignores any response whose `requestedId` is no longer the current `id` |
| After a failed decision the UI shows the real server state | `runAction()` catch block sets `actionError` and calls `refresh()` to re-read the CR, because the mock can save the change before it fails |
| The list and the detail agree on a CR's status after a decision | The detail emits `(changed)` with the updated CR, and the shell passes it to `list.updateRow()` |
| The timeline is always oldest to newest and the loaded data is not changed | The `timeline` getter copies the audit array, then sorts the copy by date |
| Every changed field appears in the diff | `isLineChanged()` in `diff.util.ts` compares quantity, unitPrice and description |

## 4. Testing strategy
<!-- What you tested (component/DOM vs pure) and why; what you deliberately skipped given the budget. -->
Overview
- The suite grew from 7 to 50 tests (Jest + TestBed + jsdom). All pass, and `npm run lint` and `npm run build` are clean.

Pure logic tests (diff.spec.ts, 5 tests)
- computeDiff is a plain function, so I test it directly without Angular: added and removed lines, quantity-only and description-only changes, and identical lines. (Totals are checked in the detail component tests, where they are rendered.)
- These are fast and pinpoint the exact bug fixed in Task 1.

Component / DOM tests (cr-detail: 34 tests, cr-list: 11 tests)
- Most tests render the real component with the real mock API and check what the user sees in the DOM (text, disabled buttons, error messages), not private fields. This tests the template and the component together, which is where most of the bugs were.
- Detail: diff panel and totals, timeline order (including timezone offsets and no mutation of the data), reject reason validation, page states (loading, error + Retry, Not found), the read-only explanation, permission gating by status AND policy, approve/reject success and failure, the in-flight guard against double submit, the `(changed)` event, and switching between CRs (including a slow, stale response arriving after a fast one).
- List: the status filter and the no-match message, loading and error states, and updateRow.
- Tests run as different users (approver, viewer) by setting `SessionService.user`, so permissions are tested the same way the app uses them.

Async and timing
- The mock API uses setTimeout. Angular's fakeAsync does not work here because the code compiles to native async/await, so I used Jest fake timers (`jest.useFakeTimers()`, `advanceTimersByTimeAsync`, `runAllTimersAsync`). This makes latency and race-condition tests fast and deterministic (I ran the suite several times with no flaky results).
- Failures are triggered with the mock's `failNext` option.

Deliberately skipped
- End-to-end browser tests (Cypress/Playwright): the component tests already cover the user flows, and an e2e setup would take a big part of the time budget.
- The app shell (AppComponent user switcher): it is demo glue; the pieces it connects (`(changed)` and `updateRow`) are tested on their own.
- Visual/CSS and snapshot tests: they break easily and do not check behaviour.
- Tests for the provided mock API itself.

## 5. Assumptions
<!-- Where the requirements left room for interpretation, the calls you made and why. -->
- The README does not say which permission allows a user to reject (the policies only cover read, approve and apply). I decided that the approve permission covers both: anyone who can approve can also reject, as long as they give a valid reason.
- The requirements say actions can be either hidden or disabled, without choosing one. I kept Approve visible but disabled for users who cannot act (the original test expects the button to exist), with a message explaining why, and I hid the Reject form, since the user could never submit it.

## 6. Where I used AI
- I used an AI assistant (Claude) throughout the project, as the brief allows.
- Understanding: it helped me learn the codebase it uses (lifecycle hooks, @Input/@Output, reactive forms, ViewState, the mock API's timing).
- Implementation: for each task it suggested the code changes, and most of the new tests were written with its help.
- How I worked with it: I went task by task, asked it to explain every part I did not understand (for example ngOnChanges, EventEmitter, runAction and the stale-response check), ran the tests and the app after each change, and made each commit myself.
- I understand the code I am submitting and can explain it.

## 7. What I'd improve with more time

- Server-side checks: the mock API does not check the CR's status or the user's permission when approving or rejecting, so the UI is the only guard. A real backend must enforce both (including the exact u / w / o scope).
- Fresh data: the list only loads once. I would add a Refresh button or polling so new CRs and decisions made by other users appear without reloading the page.
- Confirmation: ask "Are you sure?" before approving, because the decision cannot be undone.
- Retry for failed decisions: a "Try again" button next to the action error instead of asking the user to click again.
- Testing: add a few end-to-end tests (Cypress or Playwright) for the main flows, and tests for the app shell's user switcher.
- Accessibility: a full keyboard and screen-reader check of the list and the actions.
