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
