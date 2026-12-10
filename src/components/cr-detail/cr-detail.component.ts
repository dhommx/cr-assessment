import { Component, Input, OnInit } from '@angular/core';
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
export class CrDetailComponent implements OnInit {
	@Input() id!: string;

	state: ViewState<CrDetail> = idle();
	submitting = false;
	actionError?: string;
	/** Reason for rejecting; invalid (so Reject stays disabled) until it has non-blank text. */
	rejectControl = new FormControl('', { nonNullable: true, validators: [requiredReason] });

	constructor(private readonly api: CrApiService, private readonly session: SessionService) {}

	ngOnInit(): void {
		void this.load();
	}

	async load(): Promise<void> {
		this.state = loading();
		this.actionError = undefined;
		try {
			const detail = await this.api.getChangeRequest(this.session.user, this.id);
			this.state = { status: 'loaded', data: detail };
		} catch (err) {
			this.state = { status: 'error', data: null, error: (err as Error).message };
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

	/** A decision (approve or reject) needs BOTH: the CR is awaiting one, and the user holds an approve policy. */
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
		// TODO: perform the approve action through the API and reflect the outcome in the view.
		throw new Error('approve() not implemented');
	}

	async reject(): Promise<void> {
		// TODO: require a valid rejectControl, then perform the reject action through the API and
		//       reflect the outcome in the view.
		throw new Error('reject() not implemented');
	}
}
