import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormControl, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { CrApiService } from '../../api/cr-api.service';
import { SessionService } from '../../session/session.service';
import { CrDetail, TimelineEntry } from '../../models/cr.models';
import { idle, loading, ViewState } from '../../common/view-state';
import { computeDiff, DiffRow } from '../diff.util';
import { formatMoney } from '../../common/money.util';
import { canApprovePolicy } from '../../common/permissions';

/**
 * Like Validators.required, but whitespace-only text also counts as missing:
 * a reason of "   " tells the requester nothing about why their CR was rejected.
 */
export function requiredReason(control: AbstractControl<string>): ValidationErrors | null {
	return control.value.trim() ? null : { required: true };
}

/**
 * Change Request DETAIL page: loads a CR and renders the diff/preview, the approval timeline, and
 * permission-aware Approve/Reject actions. `load`, the diff binding, and the template skeleton are
 * provided; the timeline ordering, permission gating, actions, and reject validation are yours.
 */
@Component({
	selector: 'app-cr-detail',
	standalone: true,
	imports: [CommonModule, ReactiveFormsModule],
	templateUrl: './cr-detail.component.html',
})
export class CrDetailComponent implements OnInit, OnChanges {
	@Input() id!: string;
	/** Emits the CR after a decision changed it (or after a re-read), so other views (the list) can update. */
	@Output() changed = new EventEmitter<CrDetail>();

	state: ViewState<CrDetail> = idle();
	submitting = false;
	actionError?: string;
	/** Reason for rejecting; invalid (so Reject stays disabled) until it has non-blank text. */
	rejectControl = new FormControl('', { nonNullable: true, validators: [requiredReason] });

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	/**
	 * ngOnInit runs once, but the parent re-uses this component when another row is clicked and only
	 * changes `id`. Reload on later id changes (the first one is covered by ngOnInit), and drop a reject
	 * reason typed for the previous change request.
	 */
	ngOnChanges(changes: SimpleChanges): void {
		const idChange = changes['id'];
		if (idChange && !idChange.firstChange) {
			this.rejectControl.reset();
			void this.load();
		}
	}

	async load(): Promise<void> {
		const requestedId = this.id;
		this.state = loading();
		this.actionError = undefined;
		try {
			const detail = await this.api.getChangeRequest(this.session.user, requestedId);
			// The user may have picked another CR while this one was loading: ignore the stale answer.
			if (requestedId === this.id) this.state = { status: 'loaded', data: detail };
		} catch (err) {
			if (requestedId === this.id) this.state = { status: 'error', data: null, error: (err as Error).message };
		}
	}

	get detail(): CrDetail | null {
		return this.state.data;
	}

	get diff(): DiffRow[] {
		return this.detail ? computeDiff(this.detail.baselineLineItems, this.detail.proposedLineItems) : [];
	}

	/** Approval timeline, oldest-first. */
	get timeline(): TimelineEntry[] {
		// Copy before sorting: Array.sort mutates in place, and the audit belongs to the loaded state.
		// Compare as instants, not strings, so offsets or missing milliseconds can't break the order.
		// The sort is stable, so entries with the same timestamp keep the order the API gave them.
		return [...(this.detail?.audit ?? [])].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
	}

	
	get actionsUnavailableReason(): string | null {
		const cr = this.detail;
		if (!cr) return null;
		if (!canApprovePolicy(this.session.user))
			return 'You have read-only access: you can view this change request but not approve or reject it.';
		if (cr.status !== 'PENDING_APPROVAL') return `No decision needed: this change request is ${cr.status}.`;
		return null;
	}

	private get canDecide(): boolean {
		return this.detail?.status === 'PENDING_APPROVAL' && canApprovePolicy(this.session.user);
	}

	/** Whether the current user may approve the loaded CR. */
	get canApprove(): boolean {
		return this.canDecide;
	}

	/** Rejecting is the other half of the same decision, so it needs the same permission as approving. */
	get canReject(): boolean {
		return this.canDecide;
	}

	fmt(amount: number): string {
		return this.detail ? formatMoney(amount, this.detail.currency) : String(amount);
	}

	async approve(): Promise<void> {
		// Re-check here, not only in the template: a disabled button stops clicks, not direct calls.
		if (!this.canApprove || this.submitting) return;
		await this.runAction('approve', (cr, at) => this.api.approve(this.session.user, cr.id, at));
	}

	async reject(): Promise<void> {
		if (!this.canReject || this.submitting) return;
		if (this.rejectControl.invalid) {
			this.rejectControl.markAsTouched(); // surface "Please enter a reason." instead of failing silently
			return;
		}
		const reason = this.rejectControl.value.trim();
		const ok = await this.runAction('reject', (cr, at) => this.api.reject(this.session.user, cr.id, at, reason));
		if (ok) this.rejectControl.reset();
	}

	/**
	 * Shared flow for a decision. While the call is in flight `submitting` is true, which disables both
	 * buttons, so a second click on a slow network cannot send a second request.
	 * - success: show the CR the API returned (new status + new audit entry);
	 * - failure: keep the page, show `actionError`, then quietly re-read the CR, because a request that
	 *   errored may still have been applied on the server, and the buttons must reflect the real status.
	 * Returns whether the action succeeded.
	 */
	private async runAction(label: 'approve' | 'reject', call: (cr: CrDetail, at: string) => Promise<CrDetail>): Promise<boolean> {
		const cr = this.detail;
		if (!cr) return false;
		this.submitting = true;
		this.actionError = undefined;
		try {
			const updated = await call(cr, new Date().toISOString());
			if (this.detail?.id === cr.id) this.state = { status: 'loaded', data: updated };
			this.changed.emit(updated);
			return true;
		} catch (err) {
			this.actionError = `Couldn't ${label} this change request: ${(err as Error).message}. Please try again.`;
			await this.refresh(cr.id);
			return false;
		} finally {
			this.submitting = false;
		}
	}

	/** Re-read the CR without switching to the loading state; on failure keep what is on screen. */
	private async refresh(id: string): Promise<void> {
		try {
			const latest = await this.api.getChangeRequest(this.session.user, id);
			if (this.detail?.id === id) this.state = { status: 'loaded', data: latest };
			this.changed.emit(latest);
		} catch {
			// The page still shows the last known state and actionError explains what happened.
		}
	}
}
