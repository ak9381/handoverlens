// A fictional pay application (Pay app #1) from the fictional AquaSeal Contractors for work order WO-113 (DemoDev demo data).
// Rates and amounts are made up for the demo, at typical US levels (22 Dec). Tokens are filled at seed time: {DAY} is the site date of HL-10 step 6,
// {HL10}, {HL14} and {HL19} the demo's punch item keys. Columns are as a contractor might send them, so the import
// path is the same one a real bill takes (parse, guess the columns, check each line).
export const DEMO_RA1_CSV = [
  'Sr,Description of work,Qty,Unit,Rate,Amount,Punch item,Step,Date',
  ',Waterproofing and leak repairs,,,,,,,',
  '1,"Labor, membrane crew, hall bath",5,person-day,$720.00,"$3,600.00",{HL10},6,{DAY}',
  '2,"Membrane, liquid applied",1.2,gal,$68.00,$81.60,{HL10},6,{DAY}',
  '3,"Leak repair at shower wall joint, first visit (lump sum)",1,item,"$3,800.00","$3,800.00",{HL14},,',
  '4,"Leak repair at shower wall joint, return visit (lump sum)",1,item,"$4,200.00","$4,200.00",{HL19},,',
  'Total,,,,,"$11,681.60",,,',
].join('\n');

// A fictional two-part pay application (Pay app #2) from AquaSeal for WO-113 (DemoDev demo data, made-up rates): the
// schedule of values part bills the whole 120 sq ft of membrane and 160 ft of drain piping, the labor part bills 6
// person-days for the membrane.
// SmartSnagFix has 40 sq ft done and measured.
export const DEMO_RA2_CSV = [
  'Part,SOV code,Description,Qty,Unit,Rate,Amount',
  'SOV,WP-02,Waterproofing membrane,120,sq ft,$6.50,$780.00',
  'Labor,WP-02,Membrane crew,6,person-day,$720.00,"$4,320.00"',
  'SOV,PL-02,"Drain, waste and vent piping",160,ft,$42.00,"$6,720.00"',
  'Total,,,,,,"$11,820.00"',
].join('\n');

// A fictional pay application (Pay app #1) from the fictional VoltLine Electric for work order WO-122 (DemoDev demo
// data, made-up amounts), certified on an earlier day. {HL20} is the bedside switch moved on floor 20 (proven, nothing
// came back): a lump sum. {HL11} is the light box on floor 11, still being fixed: its first step was verified, so that
// step's lump sum was certified while the item stays open. The work order's retainage (the Texas pack's 10% default)
// is held on both floors.
export const DEMO_VOLT_RA1_CSV = [
  'Sr,Description of work,Qty,Unit,Rate,Amount,Punch item,Step',
  '1,"Bedside switch moved per drawing, unit 2004 (lump sum)",1,item,$780.00,$780.00,{HL20},',
  '2,"Light box recentered, unit 1103, step 1 (lump sum)",1,item,$520.00,$520.00,{HL11},1',
  'Total,,,,,"$1,300.00",,',
].join('\n');
