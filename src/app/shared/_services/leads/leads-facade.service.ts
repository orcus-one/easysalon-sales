import { Injectable, inject, signal } from '@angular/core';
import { StateService } from '../__state/state.service';
import { LeadsHelperService } from './leads-helper.service';
import { LeadsService } from './leads.service';

/**
 * Henter leads, pipeline-steg og kontakthendelser inn i StateService. Felles for alle sidene,
 * så dataene lastes én gang og deles. Sidene avleder sine tall med computed fra StateService.
 */
@Injectable({
    providedIn: 'root'
})
export class LeadsFacadeService {

    private readonly stateService = inject(StateService);
    private readonly leadsService = inject(LeadsService);
    private readonly leadsHelper = inject(LeadsHelperService);

    /** Vinduet for aktivitetstallene og loggen. */
    static readonly ActivityDays = 30;

    /** Første dag på telefonkontoen: mandag i uke 47 2026, første hele uke med dagsmål (Kenneth 2026-11-27). */
    static readonly CallAccountStart = '2026-11-16';

    /**
     * Hendelser hentes fra årsstart for månedsoversikten, minst 30 dager tilbake rett etter nyttår, og aldri
     * senere enn starten på telefonkontoen, siden saldoen der regnes fra første dag.
     */
    private eventsSince(now: Date): Date {
        const yearStart = new Date(now.getFullYear(), 0, 1);
        const thirtyDays = this.leadsHelper.addDays(now, -LeadsFacadeService.ActivityDays);
        const [y, m, d] = LeadsFacadeService.CallAccountStart.split('-').map(Number);
        const accountStart = new Date(y, m - 1, d);
        return [yearStart, thirtyDays, accountStart].reduce((first, date) => date < first ? date : first);
    }

    readonly isLoading = signal(false);
    readonly error = signal('');
    /** Tidspunktet dataene er hentet. Beregninger som «siste 30 dager» regnes fra denne. */
    readonly loadedAt = signal(new Date());

    /** Henter bare hvis ingenting er lastet ennå. Brukes når en side åpnes. */
    async ensureLoaded(): Promise<void> {
        if (this.stateService.leadsLoaded() || this.isLoading()) return;
        await this.load();
    }

    async load(): Promise<void> {
        this.isLoading.set(true);
        this.error.set('');
        try {
            const now = new Date();
            const [leads, heldBack, steps, sources, events, organisations] = await Promise.all([
                this.leadsService.getLeads(),
                this.leadsService.getHeldBackLeadCount(),
                this.leadsService.getPipelineSteps(),
                this.leadsService.getSources(),
                this.leadsService.getEvents(this.eventsSince(now)),
                this.leadsService.getOrganisations()
            ]);
            this.stateService.leads.set(leads);
            this.stateService.heldBackLeadCount.set(heldBack);
            this.stateService.pipelineSteps.set(steps);
            this.stateService.sources.set(sources);
            this.stateService.leadEvents.set(events);
            this.stateService.organisations.set(organisations);
            this.stateService.leadsLoaded.set(true);
            this.loadedAt.set(new Date());
        } catch {
            this.error.set('Fikk ikke hentet dataene. Prøv å oppdatere.');
        } finally {
            this.isLoading.set(false);
        }
    }
}
