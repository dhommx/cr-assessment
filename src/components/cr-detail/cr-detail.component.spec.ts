import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrDetailComponent } from './cr-detail.component';
import { SessionService } from '../../session/session.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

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
});
