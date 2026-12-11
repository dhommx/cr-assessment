import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { CrApiService } from '../../api/cr-api.service';
import { users } from '../../api/fixtures';
import { CrDetail, ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser, id: string): Promise<ComponentFixture<CrDetailComponent>> {
	TestBed.configureTestingModule({
		imports: [CrDetailComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrDetailComponent);
	fixture.componentInstance.id = id;
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded state
	return fixture;
}

describe('CrDetailComponent', () => {
	it('loads and renders the change request title', async () => {
		const fixture = await render(users.approver, 'CR-1');
		expect(fixture.nativeElement.querySelector('.cr-detail__header h2').textContent).toContain('Add 1 unit of SKU-A');
	});

	it('disables Approve for a read-only viewer on a pending CR', async () => {
		const fixture = await render(users.viewer, 'CR-1'); // viewer: cr_r_o only; CR-1 is PENDING_APPROVAL
		const approveBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.cr-actions__approve');
		expect(approveBtn.disabled).toBe(true);
	});

	describe('diff / preview panel', () => {
		type RenderedRow = { sku: string; kind: string | null; label: string; before: string; after: string };
		const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
		const rows = (f: ComponentFixture<CrDetailComponent>): RenderedRow[] =>
			Array.from(f.nativeElement.querySelectorAll('.cr-diff__row') as NodeListOf<HTMLElement>).map((tr) => ({
				sku: text(tr.querySelector('td')),
				kind: tr.getAttribute('data-kind'),
				label: text(tr.querySelector('.cr-diff__kind')),
				before: text(tr.querySelector('.cr-diff__before')),
				after: text(tr.querySelector('.cr-diff__after')),
			}));

		it('renders a changed and an unchanged line with before/after values (CR-1)', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(rows(fixture)).toEqual([
				{ sku: 'SKU-A', kind: 'changed', label: 'changed', before: 'Widget A: 10 × USD 500.00', after: 'Widget A: 11 × USD 500.00' },
				{ sku: 'SKU-B', kind: 'unchanged', label: 'unchanged', before: 'Widget B: 30 × USD 100.00', after: 'Widget B: 30 × USD 100.00' },
			]);
		});

		it('makes a description-only change visible, not just labelled (CR-2)', async () => {
			const fixture = await render(users.approver, 'CR-2');
			const [row] = rows(fixture);
			expect(row.kind).toBe('changed');
			expect(row.before).toContain('Widget B:');
			expect(row.after).toContain('Widget B (new supplier):');
		});

		it('renders added and removed lines with a dash on the missing side', async () => {
			const fixture = await render(users.approver, 'CR-3');
			const detail = fixture.componentInstance.detail;
			if (!detail) throw new Error('CR-3 did not load');
			detail.baselineLineItems = [{ sku: 'OLD', description: 'Old item', quantity: 1, unitPrice: 10 }];
			detail.proposedLineItems = [{ sku: 'NEW', description: 'New item', quantity: 2, unitPrice: 20 }];
			fixture.detectChanges();
			expect(rows(fixture)).toEqual([
				{ sku: 'OLD', kind: 'removed', label: 'removed', before: 'Old item: 1 × USD 10.00', after: '—' },
				{ sku: 'NEW', kind: 'added', label: 'added', before: '—', after: 'New item: 2 × USD 20.00' },
			]);
		});

		it('shows baseline total, new total and delta as money (CR-1)', async () => {
			const fixture = await render(users.approver, 'CR-1');
			const totals = text(fixture.nativeElement.querySelector('.cr-detail__totals'));
			expect(totals).toBe('USD 8,000.00 → USD 8,500.00 (Δ USD 500.00)');
		});
	});

	describe('timeline', () => {
		const renderedActions = (f: ComponentFixture<CrDetailComponent>): string[] =>
			Array.from(f.nativeElement.querySelectorAll('.cr-timeline__action') as NodeListOf<HTMLElement>).map((el) =>
				(el.textContent ?? '').trim(),
			);

		it('renders entries oldest-first when the API returns them newest-first', async () => {
			const fixture = await render(users.approver, 'CR-1'); // fixture audit: SEND_FOR_APPROVAL, SUBMIT, CREATE
			expect(renderedActions(fixture)).toEqual(['CREATE', 'SUBMIT', 'SEND_FOR_APPROVAL']);
		});

		it('keeps an already-chronological audit in the same order', async () => {
			const fixture = await render(users.approver, 'CR-2');
			expect(renderedActions(fixture)).toEqual(['CREATE', 'APPROVE', 'APPLY']);
		});

		it('does not reorder the loaded audit itself', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(fixture.componentInstance.detail?.audit.map((e) => e.action)).toEqual(['SEND_FOR_APPROVAL', 'SUBMIT', 'CREATE']);
		});

		it('orders by time, not by string, when offsets differ', async () => {
			const fixture = await render(users.approver, 'CR-3');
			const detail = fixture.componentInstance.detail;
			if (!detail) throw new Error('CR-3 did not load');
			// 10:00+03:00 is 07:00Z, so it happened BEFORE 08:00Z even though it sorts after it as text.
			detail.audit = [
				{ action: 'LATER', byUserId: 'a', at: '2026-03-03T08:00:00Z' },
				{ action: 'EARLIER', byUserId: 'a', at: '2026-03-03T10:00:00+03:00' },
			];
			fixture.detectChanges();
			expect(renderedActions(fixture)).toEqual(['EARLIER', 'LATER']);
		});
	});

	describe('reject reason validation', () => {
		const q = <T extends Element>(f: ComponentFixture<CrDetailComponent>, sel: string): T | null => f.nativeElement.querySelector(sel);
		/** Type into the reason box and leave it, as a user would. */
		function typeReason(f: ComponentFixture<CrDetailComponent>, text: string): void {
			const box = q<HTMLTextAreaElement>(f, '.cr-actions__reason');
			if (!box) throw new Error('reason box not rendered');
			box.value = text;
			box.dispatchEvent(new Event('input'));
			box.dispatchEvent(new Event('blur'));
			f.detectChanges();
		}
		const rejectBtn = (f: ComponentFixture<CrDetailComponent>) => q<HTMLButtonElement>(f, '.cr-actions__reject-btn');
		const reasonError = (f: ComponentFixture<CrDetailComponent>) => q<HTMLElement>(f, '.cr-actions__reason-error');

		it('disables Reject until a reason is entered, without nagging before the user has typed', async () => {
			const fixture = await render(users.approver, 'CR-1');
			expect(rejectBtn(fixture)?.disabled).toBe(true);
			expect(reasonError(fixture)).toBeNull();
		});

		it('enables Reject once a reason is entered', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, 'Quantity not budgeted this quarter');
			expect(rejectBtn(fixture)?.disabled).toBe(false);
			expect(reasonError(fixture)).toBeNull();
		});

		it('treats a whitespace-only reason as missing and shows the error after the box is left', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, '   ');
			expect(rejectBtn(fixture)?.disabled).toBe(true);
			expect(reasonError(fixture)?.textContent).toContain('Please enter a reason');
		});

		it('disables Reject again when the reason is cleared', async () => {
			const fixture = await render(users.approver, 'CR-1');
			typeReason(fixture, 'Not needed');
			typeReason(fixture, '');
			expect(rejectBtn(fixture)?.disabled).toBe(true);
			expect(reasonError(fixture)).not.toBeNull();
		});
	});

	describe('page states and read-only explanation', () => {
		const wait = (ms = 0): Promise<void> => jest.advanceTimersByTimeAsync(ms);
		beforeEach(() => jest.useFakeTimers());
		afterEach(() => jest.useRealTimers());

		/** Create the page but let the test configure the API before the first load starts. */
		function create(user: ReqUser, id: string): { fixture: ComponentFixture<CrDetailComponent>; api: CrApiService } {
			TestBed.configureTestingModule({
				imports: [CrDetailComponent],
				providers: [{ provide: SessionService, useValue: { user } }],
			});
			const fixture = TestBed.createComponent(CrDetailComponent);
			fixture.componentInstance.id = id;
			return { fixture, api: TestBed.inject(CrApiService) };
		}
		const q = (f: ComponentFixture<CrDetailComponent>, sel: string): HTMLElement | null => f.nativeElement.querySelector(sel);

		it('shows a loading message (and nothing else) while the change request is loading', async () => {
			const { fixture, api } = create(users.approver, 'CR-1');
			api.latencyMs = 1000;
			fixture.detectChanges();
			await wait(500);
			fixture.detectChanges();
			expect(q(fixture, '.cr-detail__loading')?.textContent).toContain('Loading change request');
			expect(q(fixture, '.cr-detail__header')).toBeNull();
			await wait(500);
			fixture.detectChanges();
			expect(q(fixture, '.cr-detail__loading')).toBeNull();
			expect(q(fixture, '.cr-detail__header')).not.toBeNull();
		});

		it('shows an error with Retry when loading fails, and Retry recovers', async () => {
			const { fixture, api } = create(users.approver, 'CR-1');
			api.failNext = true;
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-detail__error')?.textContent).toContain('Network error');
			(q(fixture, '.cr-detail__error button') as HTMLButtonElement).click();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-detail__error')).toBeNull();
			expect(q(fixture, '.cr-detail__header h2')?.textContent).toContain('Add 1 unit of SKU-A');
		});

		it("treats another org's change request as not found", async () => {
			const { fixture } = create(users.approver, 'CR-9'); // CR-9 belongs to org-beta
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-detail__error')?.textContent).toContain('Not found');
		});

		it('explains why a read-only viewer has no actions, and links it to the disabled Approve button', async () => {
			const { fixture } = create(users.viewer, 'CR-1');
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-actions__unavailable')?.textContent).toContain('read-only access');
			expect(q(fixture, '.cr-actions__approve')?.getAttribute('aria-describedby')).toBe('cr-actions-unavailable');
		});

		it('explains that a finished change request needs no decision', async () => {
			const { fixture } = create(users.approver, 'CR-2');
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-actions__unavailable')?.textContent).toContain('No decision needed: this change request is APPLIED');
		});

		it('shows no explanation when the approver can act', async () => {
			const { fixture } = create(users.approver, 'CR-1');
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			expect(q(fixture, '.cr-actions__unavailable')).toBeNull();
			expect(q(fixture, '.cr-actions__approve')?.getAttribute('aria-describedby')).toBeNull();
		});

		it('emits the updated change request after a decision so other views can update', async () => {
			const { fixture } = create(users.approver, 'CR-1');
			fixture.detectChanges();
			await wait();
			const emitted: string[] = [];
			fixture.componentInstance.changed.subscribe((cr) => emitted.push(`${cr.id}:${cr.status}`));
			const done = fixture.componentInstance.approve();
			await wait();
			await done;
			expect(emitted).toEqual(['CR-1:APPROVED']);
		});
	});

	describe('permission gating (status AND policy)', () => {
		const approveBtn = (f: ComponentFixture<CrDetailComponent>): HTMLButtonElement => f.nativeElement.querySelector('.cr-actions__approve');
		const rejectSection = (f: ComponentFixture<CrDetailComponent>): HTMLElement | null =>
			f.nativeElement.querySelector('.cr-actions__reject');

		it('enables Approve and offers Reject to an approver on a pending CR', async () => {
			const fixture = await render(users.approver, 'CR-1'); // cr_a_o + PENDING_APPROVAL
			expect(approveBtn(fixture).disabled).toBe(false);
			expect(rejectSection(fixture)).not.toBeNull();
		});

		it('does not offer Reject to a read-only viewer on a pending CR', async () => {
			const fixture = await render(users.viewer, 'CR-1');
			expect(rejectSection(fixture)).toBeNull();
		});

		it('disables Approve and hides Reject for an approver when the CR is not pending', async () => {
			const fixture = await render(users.approver, 'CR-2'); // APPLIED: nothing left to decide
			expect(approveBtn(fixture).disabled).toBe(true);
			expect(rejectSection(fixture)).toBeNull();
		});
	});

	describe('approve / reject actions', () => {
		/**
		 * Jest fake timers: `wait(ms)` moves a fake clock (and lets awaited promises settle), so a slow API
		 * (latencyMs) is tested without real waiting. Angular's fakeAsync is not used because this project
		 * compiles to native async/await, which zone.js cannot intercept. Latency is applied AFTER the page
		 * has loaded, so only the action is slow.
		 */
		const wait = (ms = 0): Promise<void> => jest.advanceTimersByTimeAsync(ms);
		beforeEach(() => jest.useFakeTimers());
		afterEach(() => jest.useRealTimers());

		async function setup(
			user: ReqUser,
			id: string,
			latencyMs = 0,
		): Promise<{ fixture: ComponentFixture<CrDetailComponent>; api: CrApiService }> {
			TestBed.configureTestingModule({
				imports: [CrDetailComponent],
				providers: [{ provide: SessionService, useValue: { user } }],
			});
			const fixture = TestBed.createComponent(CrDetailComponent);
			const api = TestBed.inject(CrApiService);
			fixture.componentInstance.id = id;
			fixture.detectChanges();
			await wait();
			fixture.detectChanges();
			api.latencyMs = latencyMs;
			return { fixture, api };
		}
		const el = <T extends Element>(f: ComponentFixture<CrDetailComponent>, sel: string): T | null => f.nativeElement.querySelector(sel);
		const status = (f: ComponentFixture<CrDetailComponent>): string =>
			(el<HTMLElement>(f, '.cr-detail__header .cr-status')?.textContent ?? '').trim();
		const click = (f: ComponentFixture<CrDetailComponent>, sel: string): void => {
			el<HTMLButtonElement>(f, sel)?.click();
			f.detectChanges();
		};
		function typeReason(f: ComponentFixture<CrDetailComponent>, text: string): void {
			const box = el<HTMLTextAreaElement>(f, '.cr-actions__reason');
			if (!box) throw new Error('reason box not rendered');
			box.value = text;
			box.dispatchEvent(new Event('input'));
			f.detectChanges();
		}

		it('approves: shows the new status and the new timeline entry, and offers no further action', async () => {
			const { fixture } = await setup(users.approver, 'CR-1');
			click(fixture, '.cr-actions__approve');
			await wait();
			fixture.detectChanges();
			expect(status(fixture)).toBe('APPROVED');
			const actions = Array.from(fixture.nativeElement.querySelectorAll('.cr-timeline__action') as NodeListOf<HTMLElement>).map((e) =>
				(e.textContent ?? '').trim(),
			);
			expect(actions[actions.length - 1]).toBe('APPROVE');
			expect(el<HTMLButtonElement>(fixture, '.cr-actions__approve')?.disabled).toBe(true);
			expect(el(fixture, '.cr-actions__reject')).toBeNull();
			expect(el(fixture, '.cr-actions__error')).toBeNull();
		});

		it('while a slow approve is in flight: shows progress, disables both actions, and ignores a second click', async () => {
			const { fixture, api } = await setup(users.approver, 'CR-1', 1000);
			const approveSpy = jest.spyOn(api, 'approve');
			typeReason(fixture, 'some reason'); // so Reject would otherwise be enabled
			click(fixture, '.cr-actions__approve');
			await wait(500);
			fixture.detectChanges();
			expect(el(fixture, '.cr-actions__pending')).not.toBeNull();
			expect(el<HTMLButtonElement>(fixture, '.cr-actions__approve')?.disabled).toBe(true);
			expect(el<HTMLButtonElement>(fixture, '.cr-actions__reject-btn')?.disabled).toBe(true);
			void fixture.componentInstance.approve(); // a double click that slips past the disabled button
			void fixture.componentInstance.reject();
			await wait(1000);
			fixture.detectChanges();
			expect(approveSpy).toHaveBeenCalledTimes(1);
			expect(fixture.componentInstance.detail?.audit.filter((e) => e.action === 'APPROVE').length).toBe(1);
			expect(el(fixture, '.cr-actions__pending')).toBeNull();
			expect(status(fixture)).toBe('APPROVED');
		});

		it('on a failed approve: keeps the page, shows the error, and re-syncs the status with the server', async () => {
			const { fixture, api } = await setup(users.approver, 'CR-1');
			api.failNext = true;
			click(fixture, '.cr-actions__approve');
			await jest.runAllTimersAsync(); // the failed action, then the quiet re-read that follows it
			fixture.detectChanges();
			expect(el(fixture, '.cr-actions__error')?.textContent).toContain("Couldn't approve this change request: Network error");
			expect(el(fixture, '.cr-detail__header h2')?.textContent).toContain('Add 1 unit of SKU-A'); // page not replaced by an error
			expect(el(fixture, '.cr-detail__error')).toBeNull();
			expect(fixture.componentInstance.submitting).toBe(false);
			// The mock API records the change before failing the response (as a real server can).
			// After re-reading, the view shows that real status instead of offering Approve again.
			expect(status(fixture)).toBe('APPROVED');
		});

		it('rejects with the trimmed reason and records it on the timeline', async () => {
			const { fixture } = await setup(users.approver, 'CR-1');
			typeReason(fixture, '  Not in this quarter’s budget  ');
			click(fixture, '.cr-actions__reject-btn');
			await wait();
			fixture.detectChanges();
			expect(status(fixture)).toBe('REJECTED');
			const last = fixture.componentInstance.timeline[fixture.componentInstance.timeline.length - 1];
			expect(last).toEqual(expect.objectContaining({ action: 'REJECT', byUserId: 'mona', note: 'Not in this quarter’s budget' }));
			expect(el(fixture, '.cr-timeline__note')?.textContent).toContain('Not in this quarter’s budget');
			expect(el(fixture, '.cr-actions__reject')).toBeNull();
		});

		it('does not call the API when reject() runs without a valid reason, and shows the reason error', async () => {
			const { fixture, api } = await setup(users.approver, 'CR-1');
			const rejectSpy = jest.spyOn(api, 'reject');
			void fixture.componentInstance.reject();
			await wait();
			fixture.detectChanges();
			expect(rejectSpy).not.toHaveBeenCalled();
			expect(el(fixture, '.cr-actions__reason-error')).not.toBeNull();
			expect(status(fixture)).toBe('PENDING_APPROVAL');
		});

		it('on a failed reject: shows the error and keeps the page', async () => {
			const { fixture, api } = await setup(users.approver, 'CR-1');
			typeReason(fixture, 'Duplicate request');
			api.failNext = true;
			click(fixture, '.cr-actions__reject-btn');
			await jest.runAllTimersAsync(); // the failed action, then the quiet re-read that follows it
			fixture.detectChanges();
			expect(el(fixture, '.cr-actions__error')?.textContent).toContain("Couldn't reject this change request: Network error");
			expect(el(fixture, '.cr-detail__header h2')).not.toBeNull();
		});

		it('never calls the API for a read-only viewer, even if approve() is called directly', async () => {
			const { fixture, api } = await setup(users.viewer, 'CR-1');
			const approveSpy = jest.spyOn(api, 'approve');
			void fixture.componentInstance.approve();
			await wait();
			expect(approveSpy).not.toHaveBeenCalled();
		});
	});

	describe('switching to another change request', () => {
		/** Binds [id] the same way the app shell does, so changing it goes through Angular's input change. */
		@Component({
			standalone: true,
			imports: [CrDetailComponent],
			template: '<app-cr-detail [id]="id"></app-cr-detail>',
		})
		class HostComponent {
			id = 'CR-1';
		}

		const wait = (ms = 0): Promise<void> => jest.advanceTimersByTimeAsync(ms);
		beforeEach(() => jest.useFakeTimers());
		afterEach(() => jest.useRealTimers());

		async function setup(): Promise<{ host: ComponentFixture<HostComponent>; api: CrApiService }> {
			TestBed.configureTestingModule({
				imports: [HostComponent],
				providers: [{ provide: SessionService, useValue: { user: users.approver } }],
			});
			const host = TestBed.createComponent(HostComponent);
			const api = TestBed.inject(CrApiService);
			host.detectChanges();
			await wait();
			host.detectChanges();
			return { host, api };
		}
		const title = (f: ComponentFixture<HostComponent>): string =>
			((f.nativeElement as HTMLElement).querySelector('.cr-detail__header h2')?.textContent ?? '').trim();
		function select(f: ComponentFixture<HostComponent>, id: string): void {
			f.componentInstance.id = id;
			f.detectChanges();
		}

		it('loads and shows the newly selected change request', async () => {
			const { host } = await setup();
			expect(title(host)).toBe('Add 1 unit of SKU-A');
			select(host, 'CR-2');
			await wait();
			host.detectChanges();
			expect(title(host)).toBe('Replace SKU-B supplier');
		});

		it('shows the newer selection even if the older request answers last', async () => {
			const { host, api } = await setup();
			// CR-2 is slow, CR-3 is fast: the user clicks CR-2, then CR-3 before CR-2 has answered.
			const real = api.getChangeRequest.bind(api);
			jest
				.spyOn(api, 'getChangeRequest')
				.mockImplementation((user, id) =>
					id === 'CR-2' ? new Promise<CrDetail>((resolve) => setTimeout(() => resolve(real(user, id)), 1000)) : real(user, id),
				);
			select(host, 'CR-2');
			select(host, 'CR-3');
			await jest.runAllTimersAsync();
			host.detectChanges();
			expect(title(host)).toBe('Extend agreement term');
		});

		it('does not carry a typed reject reason over to the next change request', async () => {
			const { host } = await setup();
			const detail = host.debugElement.children[0].componentInstance as CrDetailComponent;
			detail.rejectControl.setValue('Reason meant for CR-1');
			select(host, 'CR-9'); // other org: will fail to load, which is fine here
			await wait();
			expect(detail.rejectControl.value).toBe('');
		});
	});
});
