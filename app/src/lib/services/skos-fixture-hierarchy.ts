/**
 * The exact 10-row table of `examples/Taxonomy_Examplte.xlsx` (schemes-lang STORY-625/STORY-627, research.md
 * §6a): unzipped and read directly from `xl/sharedStrings.xml`/`xl/worksheets/sheet1.xml`, so this is the file's
 * real text, not the (truncated) text `research.md` prints for readability. Shared by STORY-625's hand-verified
 * tree test (plain rows) and STORY-627's real-file read (which must match it row-for-row) -- kept out of either
 * `*.spec.ts` file so importing one never re-registers the other's tests.
 */
export const TAXONOMY_EXAMPLE_ROWS: string[][] = [
	['Group', 'Term', 'Beschreibung'],
	['IKT', '', 'IKT Beschreibt'],
	['', 'Betriebsnahe Software', 'gruppiert laufzeitbezogene Softwareobjekte'],
	['', 'Infrastruktur Plattform', 'Ist eine technische Plattform, zur Bereitstellung'],
	['Infrastruktur Plattform', 'Appliaktionsserver-Plattform', 'Gruppierung der Plattformen, welche ausführung'],
	['', 'Clud-Plattform', 'Ist eineInfrastrukturPlattform'],
	['Appliaktionsserver-Plattform', 'Container Plattform', 'Ist eine Infrastruktur und Laufzeitplattform zur Bereitstellung'],
	['', 'Physischer Server-Plattform', 'ist eine hardwarebasierte Infrastrutkur-Plattfrom'],
	['', 'Virtualisierungs-Plattform', 'Ist eine Infrstruktur und Laufzeitp-Plattform'],
	['Virtualisierungs-Plattform', 'Hypervisor (ESX)', 'Ein Hypervisor'],
	['', 'Virtueller Server', 'Ist eine durch eine Virtualisierungs Plattform']
];
