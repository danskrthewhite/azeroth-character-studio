// Explicit DB2 component metadata, not ModelFileData flags or LOD counts.
// Class-specific geometry may be selected explicitly; no gameplay eligibility checks.
const unique=rows=>[...new Set(rows.map(r=>r.fileId))];
export function chooseNativeComponent(candidates,{race,gender,position=null,classId=null}={}){
 if(!Number.isSafeInteger(race)||![0,1].includes(gender))throw Error('Explicit native race and gender required');
 if(position!==null&&![0,1].includes(position))throw Error('Invalid component position');
 const eligible=candidates.filter(c=>{
  const s=c.component;
  if(!s)return position===null;
  return (s.ClassID===0||s.ClassID===classId)&&(position===null||s.PositionIndex===position);
 });
 const ranks=[
  eligible.filter(c=>c.component?.RaceID===race&&c.component.GenderIndex===gender),
  eligible.filter(c=>c.component?.RaceID===race&&c.component.GenderIndex===2),
  eligible.filter(c=>c.component?.RaceID===0&&c.component.GenderIndex===gender),
  eligible.filter(c=>c.component?.RaceID===0&&c.component.GenderIndex===2),
  eligible.filter(c=>!c.component)
 ];
 for(const rows of ranks){const ids=unique(rows);if(ids.length)return {fileId:ids.length===1?ids[0]:null,status:ids.length===1?'resolved':'ambiguous'};}
 return {fileId:null,status:'unavailable'};
}
// Blood Elf geometry on Skyborne is a candidate for validation, not an
// automatic claim that fitted armor is compatible.
export function candidateRaceForBody(bodyRace,itemSource){
 if(itemSource==='retail'&&[95,96].includes(bodyRace))return {race:10,requiresFitVerification:true};
 return {race:bodyRace,requiresFitVerification:false};
}
