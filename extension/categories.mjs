// One place for category behaviour. Sizes are choices to tick; nothing is preselected.
// custom: what can be made to measure; pieces: the facts must say what is included.
// labels: how the description names its measurement and closure fields. names: other words for them in facts.
const range=(from,to,step)=>Array.from({length:Math.round((to-from)/step)+1},(_,n)=>String(from+n*step));
const inches=list=>list.map(n=>n+" in");
export const CATEGORIES={
  Rings:{item:"ring",custom:"size",labels:{Length:"Ring size",Closure:"Band width"},names:{Length:"size",Closure:"width|band"},heading:"Ring details",focus:"ring size, band width, stone and setting",facts:"stone, setting, metal and purity, band width, resizable",sizeName:"Ring size",sizes:range(4,10,0.5).map(n=>"US "+n)},
  Earrings:{item:"earrings",fixed:true,labels:{Length:"Size",Closure:"Backing"},names:{Length:"hoop diameter|diameter|drop length|length|dimensions|earring size",Closure:"backing type|back type|closure|post"},heading:"Earring details",focus:"pair or single, hoop diameter or drop length, backing type",facts:"pair or single, backing type, hoop diameter or drop length, stone, metal",sizeName:"Size",sizes:["10 mm","12 mm","15 mm","18 mm","20 mm","25 mm","30 mm"]},
  Bracelets:{item:"bracelet",custom:"length",names:{Length:"bracelet length"},heading:"Bracelet details",focus:"length, width, closure, adjustability",facts:"length, width, clasp, adjustable yes or no, stone, metal",sizeName:"Length",sizes:inches(range(6,8,0.5))},
  Anklets:{item:"anklet",custom:"length",names:{Length:"anklet length"},heading:"Anklet details",focus:"length, width, closure, adjustability",facts:"length, width, clasp, adjustable yes or no, stone, metal",sizeName:"Length",sizes:inches(range(8.5,11,0.5))},
  Bangles:{item:"bangle",custom:"size",labels:{Length:"Inner diameter"},names:{Length:"diameter|bangle size|size",Closure:"opening|open or closed"},heading:"Bangle details",focus:"inner diameter, open or closed, width",facts:"inner diameter, open or closed, width, stone, metal",sizeName:"Inner diameter",sizes:inches(["2.25","2.4","2.5","2.6","2.75"])},
  Necklaces:{item:"necklace",custom:"length",names:{Length:"chain length|necklace length"},heading:"Necklace details",focus:"chain length, clasp, pendant size",facts:"chain length, clasp, pendant size, stone, metal",sizeName:"Length",sizes:inches(range(14,24,2))},
  Pendants:{item:"pendant",sizeField:"Closure",labels:{Length:"Pendant size",Closure:"Chain"},names:{Length:"size|dimensions|pendant length|pendant dimensions",Closure:"chain included|chain option|chain length"},heading:"Pendant details",focus:"pendant size, bail, whether a chain is included",facts:"pendant size, bail, chain included yes or no, stone, metal",sizeName:"Chain option",sizes:["Pendant only","With 16 in chain","With 18 in chain","With 20 in chain"]},
  Chains:{item:"chain",custom:"length",names:{Length:"chain length"},heading:"Chain details",focus:"length, width, link style, clasp",facts:"length, width, link style, clasp, metal and purity",sizeName:"Length",sizes:inches(range(16,30,2))},
  // "also" is the name Etsy uses for the same thing.
  Sets:{item:"jewelry set",pieces:true,labels:{Length:"Size"},names:{Length:"sizes|length"},label:"Jewelry sets",also:"jewelry sets",heading:"Set details",focus:"the pieces included and the size, stones and closure of each piece",facts:"pieces included, size of each piece, stones, metal and purity, closures",sizeName:"Size",sizes:[]},
  Other:{item:"jewelry piece",type:"Jewelry",labels:{Length:"Size"},names:{Length:"dimensions|length"},heading:"Product details",focus:"size and closure",facts:"size, closure, material",sizeName:"Size",sizes:[]}
};
export const categoryNames=Object.keys(CATEGORIES);
export const categoryInfo=name=>CATEGORIES[name]||CATEGORIES.Other;
export const categoryLabel=name=>categoryInfo(name).label||name;
// Categories that may legitimately name each other in a product name or title.
const families=[["Necklaces","Pendants","Chains"],["Bracelets","Bangles","Anklets"]];
export const sameFamily=(a,b)=>a===b||families.some(f=>f.includes(a)&&f.includes(b));
