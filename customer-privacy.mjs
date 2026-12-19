// Customer DTOs are intentionally separate from internal sourcing records.
const text=(v,n=1000)=>typeof v==='string'?v.trim().slice(0,n):'';
const sourceText=/\b(?:amazon(?:\.com)?|apify|rainforest|bright\s*data|alfalfa|asin|supplier|proveedor|seller|vendedor|sold by|ships from|vendido por|enviado por|prime delivery)\b|https?:\/\/|www\./i;
// Preserve genuine brand/product identity. Remove source-specific marketing and links,
// rather than pretending branded products are unbranded or made by Atlas.
export function publicName(value,fallback='Atlas Market item'){
 const v=text(value,300);
 if(!v)return fallback;
 if(/https?:\/\/|www\.|\b(?:sold by|ships from|vendido por|enviado por|available on|disponible en|amazon\.com|amazon(?:'s|’s) choice|amazon exclusive|asin|apify)\b/i.test(v))return fallback;
 return v.replace(/,\s*(?:christmas stocking stuffers|stocking stuffers|gift ideas? for|perfect gifts? for)\b.*$/i,'').replace(/\s+/g,' ').replace(/,(?=\S)/g,', ').trim()||fallback;
}
// Only exact, observed product titles receive an automatic bilingual rewrite.
// Unmatched titles retain their identity and are flagged for owner review.
const reviewedTitles=new Map([
 ['damaged screw extractor set',['Juego extractor de tornillos dañados','Damaged screw extractor set']],
 ['zulay kitchen stainless steel 8 piece cooking utensil set',['Juego de 8 utensilios de cocina Zulay Kitchen de acero inoxidable','Zulay Kitchen stainless-steel cooking utensil set, 8 pieces']],
 ['kitchenaid classic multifunction can opener and bottle opener easy to use, razor sharp stainless steel cutting wheel, soft ergonomic handles, black',['Abrelatas y abrebotellas KitchenAid Classic, negro','KitchenAid Classic can and bottle opener, black']]
]);
export function catalogCopy(row){
 const en=publicName(row.name_en),es=publicName(row.name_es,'Artículo Atlas Market');
 const same=es.toLowerCase()===en.toLowerCase();
 const reviewed=same&&reviewedTitles.get(en.toLowerCase());
 return {names:reviewed||[es,en],needs_translation:same&&!reviewed}
}
const clean=(v,n)=>{const x=text(v,n);return x&&!sourceText.test(x)?x:''};
const list=(v,n,fn)=>Array.isArray(v)?v.slice(0,n).map(fn).filter(Boolean):[];
const pair=x=>{const key=clean(x?.key,100),value=clean(x?.value,500);return key&&value?{key,value}:null};
export function localProductPhoto(v){
 return typeof v==='string'&&(/^(?:\/?assets\/)[a-zA-Z0-9._/-]+$/.test(v)&&!v.includes('..')||/^\/api\/market\/images\/[a-f0-9-]{36}$/.test(v))?v:null;
}
export function customerDetails(row){
 if(!row)return null;
 const d=JSON.parse(row.details);
 const variants=(Array.isArray(d.variants)?d.variants.slice(0,500):[]).map((v,index)=>{
  if(!/^[A-Z0-9]{10}$/.test(v?.asin||''))return null;
  const name=clean(v.name,200),attributes=list(v.attributes,10,pair);
  return name||attributes.length?{index,name,attributes}:null;
 }).filter(Boolean);
 const image=localProductPhoto(row.image);
 return {brand:publicName(d.brand,''),description:clean(d.description,6000),features:list(d.features,20,x=>clean(x,1000)),attributes:list(d.attributes,80,pair),selected:list(d.selected,10,pair),variants,images:image?[image]:[],observed_at:row.observed_at};
}
export function selectInternalVariant(row,index,version){
 if(!row||row.observed_at!==version||!Number.isSafeInteger(index)||index<0||index>=500)return null;
 const v=JSON.parse(row.details).variants?.[index];
 if(!/^[A-Z0-9]{10}$/.test(v?.asin||''))return null;
 // Only variants offered in the public DTO can be selected.
 if(!customerDetails(row).variants.some(x=>x.index===index))return null;
 return v.asin;
}
export function customerVerification(v){
 if(!v)return null;
 const states=['starting','running','checkout_required','blocked','not_checked','start_unknown','stale','exception'];
 return {state:states.includes(v.state)?v.state:'exception',estimate_cents:Number.isSafeInteger(v.estimate_cents)&&v.estimate_cents>=0?v.estimate_cents:null};
}
