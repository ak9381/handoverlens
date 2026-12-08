// A fictional running account bill from the fictional AquaSeal Contractors for work order WO-113 (DemoDev demo data).
// Rates and amounts are made up for the demo. Tokens are filled at seed time: {DAY} is the site date of HL-10 step 6,
// {HL10}, {HL14} and {HL19} the demo's punch item keys. Columns are as a contractor might send them, so the import
// path is the same one a real bill takes (parse, guess the columns, check each line).
export const DEMO_RA1_CSV = [
  'Sr,Description of work,Qty,Unit,Rate,Amount,Punch item,Step,Date',
  ',Waterproofing and leak repairs (fictional sample bill),,,,,,,',
  '1,"Labour, membrane crew, common bath",5,person-day,$320.00,"$1,600.00",{HL10},6,{DAY}',
  '2,"Membrane, liquid applied",1.2,gal,$45.00,$54.00,{HL10},6,{DAY}',
  '3,"Leak repair at sink wall joint, first visit (lump sum)",1,item,$450.00,$450.00,{HL14},,',
  '4,"Leak repair at sink wall joint, return visit (lump sum)",1,item,$650.00,$650.00,{HL19},,',
  'Total,,,,,"$2,754.00",,,',
].join('\n');
