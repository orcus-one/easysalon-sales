import { Injectable } from '@angular/core';
import {
    IActivitySummary, ICallAccount, ICallAccountWeek, ICallWeek,IDashboardKpis, IEventTypeOption, IHistoryItem, IKpiDay, IKpiMonth, IKpiWeek, IKpiYear, ILead, ILeadEvent,
    ILeadEventDetail, ILeadListItem, ILeadNote, ILifecycleCount, ILifecycleItem, IMonthlySummary, IPipelineCount, IPipelineStep, ISource, ISourceCount, ISourceSummary, IUpcomingItem
} from '../../_interfaces/interface-leads';

/**
 * Rene beregninger på leads. Ingen tilstand, ingen kall. Brukes av facadene via computed.
 */
@Injectable({
    providedIn: 'root'
})
export class LeadsHelperService {

    /** Statusen som teller som vunnet i andeler per kilde. */
    static readonly WonStatus = 'vunnet';

    /** Hendelsestypene i lead_hendelser med lesbar etikett, i visningsrekkefølge. */
    static readonly EventTypes: Array<IEventTypeOption> = [
        { type: 'ringt_klikk', label: 'Ringt' },
        { type: 'sms_klikk', label: 'SMS' },
        { type: 'epost_klikk', label: 'E-post' },
        { type: 'mote_klikk', label: 'Møte' },
        { type: 'demo_completed', label: 'Demo gjennomført' },
        { type: 'status_endret', label: 'Status endret' },
        { type: 'notat_endret', label: 'Notat endret' }
    ];

    /** Hendelsen knappen «Demo gjennomført» skriver. Vår type, derfor engelsk blant selgerens norske. */
    static readonly DemoCompletedType = 'demo_completed';
    /** Steget i pipeline_steg et lead flyttes til når demoen er holdt. */
    static readonly DemoCompletedStatus = 'demo_gjennomfort';
    static readonly StatusChangedType = 'status_endret';
    /** Steget i pipeline_steg et lead står på når demoen er booket. */
    static readonly DemoBookedStatus = 'demo_booket';

    /**
     * Om hendelsen er en booket demo. Booking har ingen egen hendelsestype, så det leses av statusendringen
     * til «Demo booket». En ombooking som flytter statusen på nytt gir en ny linje.
     */
    isDemoBooked(event: ILeadEvent): boolean {
        return event.type === LeadsHelperService.StatusChangedType && event.til_status === LeadsHelperService.DemoBookedStatus;
    }

    /**
     * Om et lead med denne statusen står på et steg før target. Status flyttes bare fremover: står leadet på
     * target eller senere, eller på en status som ikke finnes blant stegene, er svaret nei.
     */
    isBeforeStep(status: string, target: string, steps: Array<IPipelineStep>): boolean {
        const current = steps.find(s => s.nokkel === status);
        const goal = steps.find(s => s.nokkel === target);
        return current !== undefined && goal !== undefined && current.rekkefolge < goal.rekkefolge;
    }

    eventTypeLabel(type: string): string {
        return LeadsHelperService.EventTypes.find(t => t.type === type)?.label ?? type;
    }

    /** Vises når et lead ikke har kilde. */
    static readonly NoSource = '–';

    /**
     * Visningsteksten for kilden til et lead: etiketten i sources for leads.source_id. Leads som bare har den gamle
     * teksten (lagt inn av selgerens app før den skriver source_id) viser teksten som den er.
     */
    sourceLabel(lead: Pick<ILead, 'source_id' | 'kilde'>, sources: Array<ISource>): string {
        const source = lead.source_id === null ? undefined : sources.find(s => s.id === lead.source_id);
        return source?.label ?? lead.kilde ?? LeadsHelperService.NoSource;
    }

    /** Steg for en status som ikke finnes i pipeline_steg. Grå, sist i rekkefølgen. */
    unknownStep(status: string): IPipelineStep {
        return { nokkel: status, label: status, farge: '#9ca3af', rekkefolge: 999, aktiv: true };
    }

    /**
     * Leadlisten: alle leads nyeste først, med steget sitt og første planlagte dato (oppfølging eller demo)
     * fra og med i dag. Datoer som er passert vises ikke som planlagt.
     */
    leadList(leads: Array<ILead>, steps: Array<IPipelineStep>, sources: Array<ISource>, now: Date): Array<ILeadListItem> {
        const todayKey = this.toDateKey(now);
        const stepByKey = new Map(steps.map(s => [s.nokkel, s]));
        return leads
            .map(lead => {
                const planned: Array<IUpcomingItem> = [];
                if (lead.neste_oppfolging && lead.neste_oppfolging >= todayKey) {
                    planned.push({ lead, date: lead.neste_oppfolging, time: lead.oppfolging_tid, kind: 'followup' });
                }
                if (lead.demo_dato && lead.demo_dato >= todayKey) {
                    planned.push({ lead, date: lead.demo_dato, time: lead.demo_tid, kind: 'demo' });
                }
                planned.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
                return {
                    lead, step: stepByKey.get(lead.status) ?? this.unknownStep(lead.status),
                    source: this.sourceLabel(lead, sources), next: planned[0] ?? null
                };
            })
            .sort((a, b) => b.lead.opprettet_ekst.localeCompare(a.lead.opprettet_ekst));
    }

    /**
     * Fritekstsøk på navn, firma, e-post, telefon og organisasjonsnummer. query er allerede trimmet og i små
     * bokstaver. Organisasjonsnummer sammenlignes uten mellomrom, så «123 456» treffer «123456789».
     */
    leadMatches(lead: ILead, query: string): boolean {
        const compact = query.replace(/\s+/g, '');
        return [lead.navn, lead.bedriftsnavn, lead.epost, lead.telefon]
            .some(value => value !== null && value.toLowerCase().includes(query))
            || (compact !== '' && this.orgNumberDigits(lead.orgnummer).includes(compact));
    }

    private orgNumberDigits(orgnummer: string | null): string {
        return (orgnummer ?? '').replace(/\D/g, '');
    }

    /** Organisasjonsnummer med mellomrom, «123 456 789». Andre lengder vises som de er. */
    formatOrgNumber(orgnummer: string | null): string {
        const digits = this.orgNumberDigits(orgnummer);
        return digits.length === 9 ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : (orgnummer ?? '');
    }

    /** yyyy-MM i lokal tid. */
    toMonthKey(date: Date): string {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    }

    /** Innsats og resultat per måned fra januar i år til og med inneværende måned. */
    monthly(leads: Array<ILead>, events: Array<ILeadEvent>, now: Date): Array<IMonthlySummary> {
        const months = new Map<string, IMonthlySummary>();
        for (let m = 0; m <= now.getMonth(); m++) {
            const key = this.toMonthKey(new Date(now.getFullYear(), m, 1));
            months.set(key, { month: key, newLeads: 0, calls: 0, sms: 0, meetings: 0, demos: 0, demosCompleted: 0, won: 0, licenses: 0 });
        }
        const monthOf = (value: string) => value.slice(0, 7);

        for (const lead of leads) {
            const created = months.get(this.toMonthKey(new Date(lead.opprettet_ekst)));
            if (created) created.newLeads += 1;
            if (lead.demo_dato) {
                const demo = months.get(monthOf(lead.demo_dato));
                if (demo) demo.demos += 1;
            }
            if (lead.registrert_dato) {
                const won = months.get(monthOf(lead.registrert_dato));
                if (won) {
                    won.won += 1;
                    won.licenses += lead.lisenser ?? 0;
                }
            }
        }
        for (const e of events) {
            const row = months.get(this.toMonthKey(new Date(e.opprettet_at)));
            if (!row) continue;
            if (e.type === 'ringt_klikk') row.calls += 1;
            if (e.type === 'sms_klikk') row.sms += 1;
            if (e.type === 'mote_klikk') row.meetings += 1;
        }
        // Talt som på KPI-siden: et lead én gang per dag.
        for (const [day, count] of this.completedDemosByDay(events)) {
            const row = months.get(day.slice(0, 7));
            if (row) row.demosCompleted += count;
        }
        return [...months.values()];
    }

    /** Hendelser i perioden med lead og etiketter, nyeste først. */
    history(events: Array<ILeadEvent>, leads: Array<ILead>, steps: Array<IPipelineStep>, now: Date, days: number): Array<IHistoryItem> {
        const since = this.addDays(now, -days);
        return this.historyItems(events.filter(e => new Date(e.opprettet_at) >= since), leads, steps);
    }

    /** Hendelsene på én dag (yyyy-MM-dd, lokal tid), nyeste først. */
    historyForDay(events: Array<ILeadEvent>, leads: Array<ILead>, steps: Array<IPipelineStep>, dateKey: string): Array<IHistoryItem> {
        return this.historyItems(events.filter(e => this.toDateKey(new Date(e.opprettet_at)) === dateKey), leads, steps);
    }

    /** Hendelser med leadet og lesbare etiketter, nyeste først. */
    private historyItems(events: Array<ILeadEvent>, leads: Array<ILead>, steps: Array<IPipelineStep>): Array<IHistoryItem> {
        const leadById = new Map(leads.map(l => [l.id, l]));
        const stepLabel = new Map(steps.map(s => [s.nokkel, s.label]));
        return events
            .map(e => ({
                event: e,
                lead: leadById.get(e.lead_id),
                typeLabel: this.eventTypeLabel(e.type),
                fromLabel: e.fra_status ? (stepLabel.get(e.fra_status) ?? e.fra_status) : null,
                toLabel: e.til_status ? (stepLabel.get(e.til_status) ?? e.til_status) : null
            }))
            .sort((a, b) => b.event.opprettet_at.localeCompare(a.event.opprettet_at));
    }

    /** Typen på linjen i livsløpet som står for selve opprettelsen. Finnes ikke i lead_hendelser. */
    static readonly CreatedType = 'opprettet';

    /** Typen på linjene i livsløpet som er notater fra lead_notes. Finnes ikke i lead_hendelser. */
    static readonly NoteType = 'note';
    static readonly NoteLabel = 'Notat';

    /**
     * Livsløpet til ett lead: alle hendelsene, notatene fra lead_notes og opprettelsen (opprettet_ekst), nyeste
     * først. Tidspunktene sammenlignes som datoer, siden kolonnene ikke nødvendigvis har samme tidssone i teksten.
     */
    lifecycle(lead: ILead, events: Array<ILeadEventDetail>, notes: Array<ILeadNote>, steps: Array<IPipelineStep>): Array<ILifecycleItem> {
        const stepLabel = new Map(steps.map(s => [s.nokkel, s.label]));
        const items: Array<ILifecycleItem> = events.map(e => ({
            id: e.id,
            at: e.opprettet_at,
            type: e.type,
            label: this.eventTypeLabel(e.type),
            fromLabel: e.fra_status ? (stepLabel.get(e.fra_status) ?? e.fra_status) : null,
            toLabel: e.til_status ? (stepLabel.get(e.til_status) ?? e.til_status) : null,
            comment: e.kommentar?.trim() || null,
            author: null
        }));
        for (const note of notes) {
            items.push({
                id: `${LeadsHelperService.NoteType}-${note.id}`, at: note.created_at, type: LeadsHelperService.NoteType,
                label: LeadsHelperService.NoteLabel, fromLabel: null, toLabel: null, comment: note.body, author: note.created_by_email
            });
        }
        items.push({
            id: LeadsHelperService.CreatedType, at: lead.opprettet_ekst, type: LeadsHelperService.CreatedType,
            label: 'Opprettet', fromLabel: null, toLabel: null, comment: null, author: null
        });
        return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    }

    /** Antall per type på ett lead: notatene først, så hendelsene i visningsrekkefølge. Bare typer som forekommer. */
    lifecycleCounts(events: Array<ILeadEventDetail>, notes: Array<ILeadNote>): Array<ILifecycleCount> {
        return [
            { type: LeadsHelperService.NoteType, label: LeadsHelperService.NoteLabel, count: notes.length },
            ...LeadsHelperService.EventTypes
                .map(t => ({ type: t.type, label: t.label, count: events.filter(e => e.type === t.type).length }))
        ].filter(c => c.count > 0);
    }

    /** Dato som yyyy-MM-dd i lokal tid, samme form som date-kolonnene i basen. */
    toDateKey(date: Date): string {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    /** Om teksten er en gyldig dato på formen yyyy-MM-dd. */
    isDateKey(value: string): boolean {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const [y, m, d] = value.split('-').map(Number);
        return this.toDateKey(new Date(y, m - 1, d)) === value;
    }

    /** Klokken 12 lokal tid på datoen, som ISO-tidspunkt. Midt på dagen, så tidspunktet ikke glir over på nabodagen. */
    noonIso(dateKey: string): string {
        const [y, m, d] = dateKey.split('-').map(Number);
        return new Date(y, m - 1, d, 12).toISOString();
    }

    addDays(date: Date, days: number): Date {
        const copy = new Date(date);
        copy.setDate(copy.getDate() + days);
        return copy;
    }

    /**
     * Norske offentlige høytidsdager 2026 til 2028 som statisk liste (Kenneth 2026-11-10). Må fylles på
     * før 2029. Bevegelige dager er regnet fra påskedag: 5. april 2026, 28. mars 2027 og 16. april 2028.
     */
    static readonly Holidays: ReadonlyMap<string, string> = new Map([
        ['2026-01-01', 'Første nyttårsdag'], ['2026-04-02', 'Skjærtorsdag'], ['2026-04-03', 'Langfredag'],
        ['2026-04-05', 'Første påskedag'], ['2026-04-06', 'Andre påskedag'], ['2026-05-01', 'Arbeidernes dag'],
        ['2026-05-14', 'Kristi himmelfartsdag'], ['2026-05-17', 'Grunnlovsdagen'], ['2026-05-24', 'Første pinsedag'],
        ['2026-05-25', 'Andre pinsedag'], ['2026-12-25', 'Første juledag'], ['2026-12-26', 'Andre juledag'],

        ['2027-01-01', 'Første nyttårsdag'], ['2027-03-25', 'Skjærtorsdag'], ['2027-03-26', 'Langfredag'],
        ['2027-03-28', 'Første påskedag'], ['2027-03-29', 'Andre påskedag'], ['2027-05-01', 'Arbeidernes dag'],
        ['2027-05-06', 'Kristi himmelfartsdag'], ['2027-05-16', 'Første pinsedag'], ['2027-05-17', 'Grunnlovsdagen og andre pinsedag'],
        ['2027-12-25', 'Første juledag'], ['2027-12-26', 'Andre juledag'],

        ['2028-01-01', 'Første nyttårsdag'], ['2028-04-13', 'Skjærtorsdag'], ['2028-04-14', 'Langfredag'],
        ['2028-04-16', 'Første påskedag'], ['2028-04-17', 'Andre påskedag'], ['2028-05-01', 'Arbeidernes dag'],
        ['2028-05-17', 'Grunnlovsdagen'], ['2028-05-25', 'Kristi himmelfartsdag'], ['2028-06-04', 'Første pinsedag'],
        ['2028-06-05', 'Andre pinsedag'], ['2028-12-25', 'Første juledag'], ['2028-12-26', 'Andre juledag']
    ]);

    /**
     * Fridager utenom de offentlige høytidsdagene: ferie, sykdom og dager som julaften (Kenneth 2026-11-27).
     * De behandles som helligdager overalt: dagsmålet gjelder ikke, telefonkontoen trekkes ikke, og telefoner
     * som likevel tas teller. Føres inn her for hånd, én linje per dag med dato (yyyy-MM-dd) og hva dagen er,
     * for eksempel ['2026-12-24', 'Julaften'] eller ['2027-02-22', 'Ferie'].
     */
    static readonly DaysOff: ReadonlyMap<string, string> = new Map<string, string>([
        ['2026-12-24', 'Julaften'], ['2026-12-27', 'Romjul'], ['2026-12-28', 'Romjul'], ['2026-12-29', 'Romjul'],
        ['2026-12-30', 'Romjul'], ['2026-12-31', 'Nyttårsaften'],
        ['2027-12-24', 'Julaften'], ['2027-12-27', 'Romjul'], ['2027-12-28', 'Romjul'], ['2027-12-29', 'Romjul'],
        ['2027-12-30', 'Romjul'], ['2027-12-31', 'Nyttårsaften'],
        ['2028-12-24', 'Julaften'], ['2028-12-27', 'Romjul'], ['2028-12-28', 'Romjul'], ['2028-12-29', 'Romjul'],
        ['2028-12-30', 'Romjul'], ['2028-12-31', 'Nyttårsaften']
    ]);

    /** Én dag målt mot dagsmålet: arbeidsdag, helg eller helligdag, og om målet ble nådd. Felles for KPI-siden og grafen på Oversikt. */
    private kpiDay(date: Date, calls: number, target: number, todayKey: string): IKpiDay {
        const key = this.toDateKey(date);
        const holiday = LeadsHelperService.Holidays.get(key);
        const holidayName = holiday ?? LeadsHelperService.DaysOff.get(key) ?? null;
        const weekday = date.getDay();
        const kind = holiday ? 'holiday' : holidayName ? 'dayoff' : (weekday === 0 || weekday === 6) ? 'weekend' : 'workday';
        const isFuture = key > todayKey;
        return {
            date: key, dayOfMonth: date.getDate(), kind, holidayName, isFuture, isToday: key === todayKey, calls,
            met: kind === 'workday' && !isFuture && calls >= target
        };
    }

    /**
     * Antall leads som er ringt per dag (yyyy-MM-dd, lokal tid). Målet gjelder hvor mange som nås, så flere
     * telefoner til samme lead samme dag teller som én (Kenneth 2026-11-12). Samme lead en annen dag teller på nytt.
     */
    private calledLeadsByDay(events: Array<ILeadEvent>): Map<string, number> {
        const leadsByDay = new Map<string, Set<string>>();
        for (const e of events) {
            if (e.type !== 'ringt_klikk') continue;
            const key = this.toDateKey(new Date(e.opprettet_at));
            const leads = leadsByDay.get(key);
            if (leads) leads.add(e.lead_id); else leadsByDay.set(key, new Set([e.lead_id]));
        }
        return new Map([...leadsByDay].map(([key, leads]) => [key, leads.size]));
    }

    /** Leads ringt per dag de siste days dagene til og med i dag, målt mot dagsmålet som på KPI-siden. */
    dailyCalls(events: Array<ILeadEvent>, now: Date, days: number, target: number): Array<IKpiDay> {
        const todayKey = this.toDateKey(now);
        const callsByDay = this.calledLeadsByDay(events);
        const result: Array<IKpiDay> = [];
        for (let i = days - 1; i >= 0; i--) {
            const date = this.addDays(now, -i);
            result.push(this.kpiDay(date, callsByDay.get(this.toDateKey(date)) ?? 0, target, todayKey));
        }
        return result;
    }

    /**
     * Telefonene i inneværende uke mot ukemålet, som er dagsmålet ganger arbeidsdagene i uken (Kenneth
     * 2026-11-26: 25 x 5 = 125). En helligdag teller ikke som arbeidsdag, som ellers på KPI-siden, så uken får
     * lavere mål. Telefoner i helg teller med i ukens antall.
     * Skjemaet og dagsmålet for resten av uken regnes fra starten av dagen: er han 10 etter med to arbeidsdager
     * igjen, blir dagsmålet 30 for hver av dem.
     */
    callWeek(events: Array<ILeadEvent>, now: Date, dayTarget: number): ICallWeek {
        const todayKey = this.toDateKey(now);
        const callsByDay = this.calledLeadsByDay(events);
        // getDay gir søndag = 0; uken begynner mandag.
        const monday = this.addDays(now, -((now.getDay() + 6) % 7));
        const days = Array.from({ length: 7 }, (_, i) => {
            const date = this.addDays(monday, i);
            return this.kpiDay(date, callsByDay.get(this.toDateKey(date)) ?? 0, dayTarget, todayKey);
        });
        const workdays = days.filter(d => d.kind === 'workday');
        const before = days.filter(d => !d.isFuture && !d.isToday);

        const target = dayTarget * workdays.length;
        const calls = days.filter(d => !d.isFuture).reduce((sum, d) => sum + d.calls, 0);
        const callsBefore = before.reduce((sum, d) => sum + d.calls, 0);
        const workdaysLeft = workdays.filter(d => d.isFuture || d.isToday).length;
        const dailyNeed = workdaysLeft > 0 ? Math.max(0, Math.ceil((target - callsBefore) / workdaysLeft)) : 0;
        const today = workdays.find(d => d.isToday);

        return {
            calls,
            target,
            remaining: Math.max(0, target - calls),
            balance: callsBefore - dayTarget * before.filter(d => d.kind === 'workday').length,
            workdaysLeft,
            dailyNeed,
            todayRemaining: today ? Math.max(0, dailyNeed - today.calls) : null
        };
    }

    /**
     * Telefonkontoen (Kenneth 2026-11-27): en løpende saldo fra og med startKey som aldri nullstilles. Hver
     * arbeidsdag til og med i dag trekker dagsmålet, hver telefon setter inn 1. Helg og helligdag trekker
     * ikke, men telefoner de dagene teller som innskudd. Dagens trekk er med fra morgenen, så saldoen viser
     * hva som må til for å være i balanse i kveld.
     * aim er det han bør sikte på per dag for å bygge buffer; daysToBalance sier hvor mange arbeidsdager på
     * aim som henter inn det saldoen var i minus ved starten av dagen.
     */
    callAccount(events: Array<ILeadEvent>, now: Date, dayTarget: number, aim: number, startKey: string): ICallAccount {
        const todayKey = this.toDateKey(now);
        const callsByDay = this.calledLeadsByDay(events);
        const [y, m, d] = startKey.split('-').map(Number);
        const start = new Date(y, m - 1, d);

        const weeks: Array<ICallAccountWeek> = [];
        let balance = 0, balanceBefore = 0, calls = 0, required = 0, daysMet = 0, workdaysPassed = 0;
        let todayIsWorkday = false;

        for (let date = start; this.toDateKey(date) <= todayKey; date = this.addDays(date, 1)) {
            const day = this.kpiDay(date, callsByDay.get(this.toDateKey(date)) ?? 0, dayTarget, todayKey);
            const monday = this.addDays(date, -((date.getDay() + 6) % 7));
            const mondayKey = this.toDateKey(monday);
            let week = weeks[weeks.length - 1];
            if (!week || week.start !== mondayKey) {
                const workdays = Array.from({ length: 7 }, (_, i) => this.addDays(monday, i))
                    .filter(x => this.kpiDay(x, 0, dayTarget, todayKey).kind === 'workday' && this.toDateKey(x) >= startKey).length;
                week = { week: this.isoWeekNumber(monday), start: mondayKey, calls: 0, required: 0, change: 0, balance: 0, daysMet: 0, workdays, isCurrent: false };
                weeks.push(week);
            }
            const dayRequired = day.kind === 'workday' ? dayTarget : 0;
            if (day.isToday) { balanceBefore = balance; todayIsWorkday = day.kind === 'workday'; week.isCurrent = true; }
            balance += day.calls - dayRequired;
            calls += day.calls;
            required += dayRequired;
            week.calls += day.calls;
            week.required += dayRequired;
            week.change += day.calls - dayRequired;
            week.balance = balance;
            if (day.kind === 'workday') workdaysPassed++;
            if (day.met) { daysMet++; week.daysMet++; }
        }

        return {
            start: startKey, balance, calls, required, workdaysPassed, daysMet,
            todayToBalance: todayIsWorkday ? Math.max(0, -balance) : null,
            daysToBalance: balanceBefore < 0 && aim > dayTarget ? Math.ceil(-balanceBefore / (aim - dayTarget)) : 0,
            weeks
        };
    }

    /** ISO-ukenummeret for uken som begynner på mandagen. Torsdagen avgjør hvilket år uken hører til. */
    private isoWeekNumber(monday: Date): number {
        const weekOne = this.isoWeekOneStart(this.addDays(monday, 3).getFullYear());
        return Math.round((monday.getTime() - weekOne.getTime()) / (7 * 86_400_000)) + 1;
    }

    /**
     * Telefoner per dag i én måned målt mot et dagsmål. Helg og helligdag er med i rutenettet for at ukene
     * skal stemme, men teller ikke mot målet. Dager etter i dag vises uten tall. Oppsummeringen gjelder
     * arbeidsdagene til og med i dag.
     */
    callKpiMonth(events: Array<ILeadEvent>, year: number, monthIndex: number, target: number, now: Date): IKpiMonth {
        const todayKey = this.toDateKey(now);
        const monthKey = this.toMonthKey(new Date(year, monthIndex, 1));
        const callsByDay = this.calledLeadsByDay(events);

        const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
        const days: Array<IKpiDay> = [];
        for (let d = 1; d <= daysInMonth; d++) {
            const date = new Date(year, monthIndex, d);
            days.push(this.kpiDay(date, callsByDay.get(this.toDateKey(date)) ?? 0, target, todayKey));
        }

        const passed = days.filter(day => day.kind === 'workday' && !day.isFuture);
        const callsOnWorkdays = passed.reduce((sum, day) => sum + day.calls, 0);
        // getDay gir søndag = 0; vi vil ha mandag først.
        const leadingBlanks = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
        return {
            month: monthKey,
            leadingBlanks,
            days,
            workdaysPassed: passed.length,
            daysMet: passed.filter(day => day.met).length,
            callsOnWorkdays,
            averageCalls: passed.length === 0 ? 0 : callsOnWorkdays / passed.length
        };
    }

    /** Mandagen i ISO-uke 1: 4. januar er alltid i uke 1. */
    private isoWeekOneStart(year: number): Date {
        const jan4 = new Date(year, 0, 4);
        return this.addDays(jan4, -((jan4.getDay() + 6) % 7));
    }

    /** Antall ISO-uker i året, 52 eller 53. 28. desember er alltid i årets siste uke. */
    isoWeeksInYear(year: number): number {
        const dec28 = new Date(year, 11, 28);
        const diffDays = Math.round((dec28.getTime() - this.isoWeekOneStart(year).getTime()) / 86_400_000);
        return Math.floor(diffDays / 7) + 1;
    }

    /**
     * Om hendelsen sier at en demo er holdt. Bare hendelsen knappen «Demo gjennomført» skriver teller
     * (Kenneth 2026-11-26). En statusendring til «Demo gjennomført» teller ikke, heller ikke de fra før knappen.
     */
    isDemoCompleted(event: ILeadEvent): boolean {
        return event.type === LeadsHelperService.DemoCompletedType;
    }

    /**
     * Antall leads merket «demo gjennomført» per dag (yyyy-MM-dd, lokal tid). Et lead teller én gang per dag, så
     * to trykk på samme lead samme dag teller som én. Samme lead en annen dag teller på nytt, siden en kunde kan
     * få flere demoer (Kenneth 2026-11-26).
     */
    private completedDemosByDay(events: Array<ILeadEvent>): Map<string, number> {
        const leadsByDay = new Map<string, Set<string>>();
        for (const e of events) {
            if (!this.isDemoCompleted(e)) continue;
            const key = this.toDateKey(new Date(e.opprettet_at));
            const leads = leadsByDay.get(key);
            if (leads) leads.add(e.lead_id); else leadsByDay.set(key, new Set([e.lead_id]));
        }
        return new Map([...leadsByDay].map(([key, leads]) => [key, leads.size]));
    }

    /**
     * Demoer merket gjennomført de siste dagene til og med i dag, talt som på KPI-siden: et lead én gang per dag.
     * Hendelsene hentes fra årsstart, så tidlig i januar dekker tallet bare dagene i år.
     */
    completedDemosSince(events: Array<ILeadEvent>, now: Date, days: number): number {
        const sinceKey = this.toDateKey(this.addDays(now, -days));
        const todayKey = this.toDateKey(now);
        return [...this.completedDemosByDay(events)]
            .reduce((sum, [day, count]) => day >= sinceKey && day <= todayKey ? sum + count : sum, 0);
    }

    /**
     * Demoer per ISO-uke i ett år målt mot et ukemål. Demoer telles på demo_dato, så uker frem i tid viser det
     * som er booket. Inneværende uke regnes som passert og måles mot målet. Uke 1 kan begynne i desember
     * året før og siste uke kan slutte i januar året etter; demoer der telles i den uken.
     * Gjennomført telles for seg, på dagen det ble registrert, og måles ikke mot målet. Hendelsene hentes fra
     * årsstart, så dager i uke 1 som ligger i desember året før er ikke med i det tallet.
     */
    demoKpiYear(leads: Array<ILead>, events: Array<ILeadEvent>, year: number, target: number, now: Date): IKpiYear {
        const todayKey = this.toDateKey(now);
        const weekOneStart = this.isoWeekOneStart(year);
        const completedByDay = [...this.completedDemosByDay(events)];
        const weeks: Array<IKpiWeek> = [];
        for (let w = 1; w <= this.isoWeeksInYear(year); w++) {
            const startDate = this.addDays(weekOneStart, (w - 1) * 7);
            const start = this.toDateKey(startDate);
            const end = this.toDateKey(this.addDays(startDate, 6));
            const demos = leads.filter(l => l.demo_dato !== null && l.demo_dato >= start && l.demo_dato <= end).length;
            const completed = completedByDay.reduce((sum, [day, count]) => day >= start && day <= end ? sum + count : sum, 0);
            const isFuture = start > todayKey;
            weeks.push({
                week: w, start, end, isFuture, isCurrent: start <= todayKey && todayKey <= end, demos, completed,
                met: !isFuture && demos >= target
            });
        }
        const passed = weeks.filter(week => !week.isFuture);
        const demosOnPassedWeeks = passed.reduce((sum, week) => sum + week.demos, 0);
        return {
            year,
            weeks,
            weeksPassed: passed.length,
            weeksMet: passed.filter(week => week.met).length,
            demosOnPassedWeeks,
            averageDemos: passed.length === 0 ? 0 : demosOnPassedWeeks / passed.length,
            demosTotal: weeks.reduce((sum, week) => sum + week.demos, 0),
            completedTotal: weeks.reduce((sum, week) => sum + week.completed, 0)
        };
    }

    kpis(leads: Array<ILead>, now: Date): IDashboardKpis {
        const since30 = this.addDays(now, -30);
        const since30Key = this.toDateKey(since30);
        const todayKey = this.toDateKey(now);

        const wonLast30 = leads.filter(l => l.registrert_dato !== null && l.registrert_dato >= since30Key);

        return {
            total: leads.length,
            newLast30: leads.filter(l => new Date(l.opprettet_ekst) >= since30).length,
            upcomingDemos: leads.filter(l => l.demo_dato !== null && l.demo_dato >= todayKey).length,
            wonLast30: wonLast30.length,
            licensesLast30: wonLast30.reduce((sum, l) => sum + (l.lisenser ?? 0), 0)
        };
    }

    /** Antall per steg i appens rekkefølge. Statuser uten steg legges til sist som ukjente. */
    pipeline(leads: Array<ILead>, steps: Array<IPipelineStep>): Array<IPipelineCount> {
        const counts = new Map<string, number>();
        for (const lead of leads) {
            counts.set(lead.status, (counts.get(lead.status) ?? 0) + 1);
        }
        const total = leads.length || 1;
        const known = new Set(steps.map(s => s.nokkel));

        const result: Array<IPipelineCount> = steps.map(step => ({
            step,
            count: counts.get(step.nokkel) ?? 0,
            share: (counts.get(step.nokkel) ?? 0) / total
        }));

        for (const [status, count] of counts) {
            if (!known.has(status)) {
                result.push({
                    step: this.unknownStep(status),
                    count,
                    share: count / total
                });
            }
        }
        return result;
    }

    /**
     * Kildene som finnes blant leadene med antall, største først. Brukes som kildefilter. Den valgte kilden
     * (selected, tom = ingen) er alltid med, også med null leads, så filteret kan slås av.
     */
    sourceCounts(items: Array<ILeadListItem>, selected: string): Array<ISourceCount> {
        const counts = new Map<string, number>();
        if (selected !== '') counts.set(selected, 0);
        for (const item of items) counts.set(item.source, (counts.get(item.source) ?? 0) + 1);
        return [...counts.entries()]
            .map(([source, count]) => ({ source, label: source === LeadsHelperService.NoSource ? 'Uten kilde' : source, count }))
            .sort((a, b) => b.count - a.count);
    }

    /** Antall og andel vunnet per kilde, største kilde først. */
    bySource(leads: Array<ILead>, sources: Array<ISource>): Array<ISourceSummary> {
        const groups = new Map<string, { total: number; won: number }>();
        for (const lead of leads) {
            const label = this.sourceLabel(lead, sources);
            const key = label === LeadsHelperService.NoSource ? 'Ukjent' : label;
            const group = groups.get(key) ?? { total: 0, won: 0 };
            group.total += 1;
            if (lead.status === LeadsHelperService.WonStatus) group.won += 1;
            groups.set(key, group);
        }
        return [...groups.entries()]
            .map(([label, g]) => ({ label, total: g.total, won: g.won, wonShare: g.total ? g.won / g.total : 0 }))
            .sort((a, b) => b.total - a.total);
    }

    /** Unike leads kontaktet per type i dag, i går og siste 7, 14 og 30 dager, i fast rekkefølge. */
    activity(events: Array<ILeadEvent>, now: Date): Array<IActivitySummary> {
        const todayKey = this.toDateKey(now);
        const yesterdayKey = this.toDateKey(this.addDays(now, -1));
        const since7 = this.addDays(now, -7);
        const since14 = this.addDays(now, -14);
        const since30 = this.addDays(now, -30);
        const labels: Array<[string, string]> = [
            ['ringt_klikk', 'Ringt'],
            ['sms_klikk', 'SMS'],
            ['epost_klikk', 'E-post'],
            ['mote_klikk', 'Møte']
        ];
        return labels.map(([type, label]) => {
            const ofType = events.filter(e => e.type === type);
            const last30 = ofType.filter(e => new Date(e.opprettet_at) >= since30);
            const last14 = last30.filter(e => new Date(e.opprettet_at) >= since14);
            const last7 = last14.filter(e => new Date(e.opprettet_at) >= since7);
            const today = last7.filter(e => this.toDateKey(new Date(e.opprettet_at)) === todayKey);
            const yesterday = last7.filter(e => this.toDateKey(new Date(e.opprettet_at)) === yesterdayKey);
            return {
                type,
                label,
                leadsToday: new Set(today.map(e => e.lead_id)).size,
                leadsYesterday: new Set(yesterday.map(e => e.lead_id)).size,
                leadsLast7: new Set(last7.map(e => e.lead_id)).size,
                leadsLast14: new Set(last14.map(e => e.lead_id)).size,
                leadsLast30: new Set(last30.map(e => e.lead_id)).size,
                eventsLast30: last30.length
            };
        });
    }

    /** Oppfølginger og demoer fra og med i dag til og med om `days` dager, tidligst først. */
    upcoming(leads: Array<ILead>, now: Date, days: number): Array<IUpcomingItem> {
        const fromKey = this.toDateKey(now);
        const toKey = this.toDateKey(this.addDays(now, days));
        const items: Array<IUpcomingItem> = [];

        for (const lead of leads) {
            if (lead.neste_oppfolging && lead.neste_oppfolging >= fromKey && lead.neste_oppfolging <= toKey) {
                items.push({ lead, date: lead.neste_oppfolging, time: lead.oppfolging_tid, kind: 'followup' });
            }
            if (lead.demo_dato && lead.demo_dato >= fromKey && lead.demo_dato <= toKey) {
                items.push({ lead, date: lead.demo_dato, time: lead.demo_tid, kind: 'demo' });
            }
        }
        return items.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
    }
}
