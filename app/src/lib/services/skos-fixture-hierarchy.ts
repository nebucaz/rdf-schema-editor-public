/**
 * The exact 13-row table of `examples/Taxonomy_Examplte.xlsx` (schemes-lang STORY-625/STORY-627, research.md
 * §6a; import-key-missspelled STORY-630): unzipped and read directly from `xl/sharedStrings.xml`/
 * `xl/worksheets/sheet1.xml`, so this is the file's real text, not the (truncated) text `research.md` prints
 * for readability. Shared by STORY-625's hand-verified tree test (plain rows) and STORY-627's real-file read
 * (which must match it row-for-row) -- kept out of either `*.spec.ts` file so importing one never re-registers
 * the other's tests. Rows 7, 13 and 14 (the `Datenspeicherung-Plattform` term and the `Datenspeicherung
 * Plattform`/`Block Storage-Plattform`/`Datensicherungs-Plattform` group) were added by the user as a
 * regression fixture for STORY-630: `Datenspeicherung Plattform` (row 13's Group, a space) and
 * `Datenspeicherung-Plattform` (row 7's Term, a dash) mint the identical concept IRI.
 */
export const TAXONOMY_EXAMPLE_ROWS: string[][] = [
	['Group', 'Term', 'Beschreibung'],
	['IKT', '', 'IKT Beschreibt'],
	['', 'Betriebsnahe Software', 'gruppiert laufzeitbezogene Softwareobjekte'],
	['', 'Infrastruktur Plattform', 'Ist eine technische Plattform, zur Bereitstellung'],
	['Infrastruktur Plattform', 'Appliaktionsserver-Plattform', 'Gruppierung der Plattformen, welche ausführung'],
	['', 'Clud-Plattform', 'Ist eineInfrastrukturPlattform'],
	['', 'Datenspeicherung-Plattform', 'Ist eine Infrastrukturplattform zur persistenten Speicherung'],
	['Appliaktionsserver-Plattform', 'Container Plattform', 'Ist eine Infrastruktur und Laufzeitplattform zur Bereitstellung'],
	['', 'Physischer Server-Plattform', 'ist eine hardwarebasierte Infrastrutkur-Plattfrom'],
	['', 'Virtualisierungs-Plattform', 'Ist eine Infrstruktur und Laufzeitp-Plattform'],
	['Virtualisierungs-Plattform', 'Hypervisor (ESX)', 'Ein Hypervisor'],
	['', 'Virtueller Server', 'Ist eine durch eine Virtualisierungs Plattform'],
	['Datenspeicherung Plattform', 'Block Storage-Plattform', 'ist eine Datenspeicherung Plattform zur blockbasierten Speicherung'],
	['', 'Datensicherungs-Plattform', 'Ist eine Datenspeicherung Plattform zur Sicherung und Wiederherstellung von']
];
