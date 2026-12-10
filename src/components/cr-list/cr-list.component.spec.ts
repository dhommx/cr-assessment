import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CrListComponent } from './cr-list.component';
import { SessionService } from '../../session/session.service';
import { users } from '../../api/fixtures';
import { ReqUser } from '../../models/cr.models';

const flush = () => new Promise((r) => setTimeout(r, 0));

async function render(user: ReqUser): Promise<ComponentFixture<CrListComponent>> {
	TestBed.configureTestingModule({
		imports: [CrListComponent],
		providers: [{ provide: SessionService, useValue: { user } }],
	});
	await TestBed.compileComponents();
	const fixture = TestBed.createComponent(CrListComponent);
	fixture.detectChanges(); // ngOnInit -> load()
	await flush(); // let the mock API resolve
	fixture.detectChanges(); // render the loaded/empty state
	return fixture;
}

describe('CrListComponent', () => {
	it('renders a row per change request in the user org', async () => {
		const fixture = await render(users.approver);
		expect(fixture.nativeElement.querySelectorAll('.cr-list__row').length).toBe(3); // org-alpha: CR-1, CR-2, CR-3
	});

	it('shows the empty state when the org has no change requests', async () => {
		const fixture = await render({ id: 'x', orgCode: 'org-empty', policies: ['cr_r_o'] });
		expect(fixture.nativeElement.querySelector('.cr-list__empty')).not.toBeNull();
		expect(fixture.nativeElement.querySelector('.cr-list__table')).toBeNull();
	});

	describe('status filter', () => {
		/** Pick a status in the dropdown the way a user does, then re-render. */
		function chooseStatus(fixture: ComponentFixture<CrListComponent>, status: string): void {
			const select: HTMLSelectElement = fixture.nativeElement.querySelector('.cr-list__filter');
			select.value = status;
			select.dispatchEvent(new Event('change'));
			fixture.detectChanges();
		}
		const renderedIds = (fixture: ComponentFixture<CrListComponent>): string[] =>
			Array.from(fixture.nativeElement.querySelectorAll('.cr-list__row td:first-child') as NodeListOf<HTMLElement>).map((td) =>
				(td.textContent ?? '').trim(),
			);

		it('shows every row when ALL is selected (the default)', async () => {
			const fixture = await render(users.approver);
			expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		});

		it('narrows the rendered table to the chosen status', async () => {
			const fixture = await render(users.approver);
			chooseStatus(fixture, 'APPLIED');
			expect(renderedIds(fixture)).toEqual(['CR-2']);
			expect(fixture.componentInstance.visibleRows.map((r) => r.id)).toEqual(['CR-2']);
		});

		it('returns to every row when switching back to ALL', async () => {
			const fixture = await render(users.approver);
			chooseStatus(fixture, 'DRAFT');
			chooseStatus(fixture, 'ALL');
			expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
		});

		it('shows a no-match message (not the empty state) when no row has the chosen status', async () => {
			const fixture = await render(users.approver);
			chooseStatus(fixture, 'REJECTED'); // org-alpha has no rejected CRs
			const el: HTMLElement = fixture.nativeElement;
			expect(el.querySelector('.cr-list__no-match')?.textContent).toContain('REJECTED');
			expect(el.querySelector('.cr-list__table')).toBeNull();
			expect(el.querySelector('.cr-list__empty')).toBeNull();
		});

		it('"Show all" in the no-match message clears the filter', async () => {
			const fixture = await render(users.approver);
			chooseStatus(fixture, 'REJECTED');
			(fixture.nativeElement.querySelector('.cr-list__clear-filter') as HTMLButtonElement).click();
			fixture.detectChanges();
			expect(renderedIds(fixture)).toEqual(['CR-1', 'CR-2', 'CR-3']);
			expect((fixture.nativeElement.querySelector('.cr-list__filter') as HTMLSelectElement).value).toBe('ALL');
		});
	});
});
