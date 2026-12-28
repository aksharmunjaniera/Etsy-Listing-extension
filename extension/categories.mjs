// One place for category behaviour. Sizes are choices to tick; nothing is preselected.
const range=(from,to,step)=>Array.from({length:Math.round((to-from)/step)+1},(_,n)=>String(from+n*step));
const inches=list=>list.map(n=>n+" in");
export const CATEGORIES={
  Rings:{heading:"Ring Details",focus:"ring size, band width, stone and setting",facts:"stone, setting, metal and purity, band width, resizable",sizeName:"Ring size",sizes:range(4,10,0.5).map(n=>"US "+n)},
  Earrings:{heading:"Earring Details",focus:"pair or single, hoop diameter or drop length, backing type",facts:"pair or single, backing type, hoop diameter or drop length, stone, metal",sizeName:"Size",sizes:["10 mm","12 mm","15 mm","18 mm","20 mm","25 mm","30 mm"]},
  Bracelets:{heading:"Bracelet Details",focus:"length, width, closure, adjustability",facts:"length, width, clasp, adjustable yes or no, stone, metal",sizeName:"Length",sizes:inches(range(6,8,0.5))},
  Bangles:{heading:"Bangle Details",focus:"inner diameter, open or closed, width",facts:"inner diameter, open or closed, width, stone, metal",sizeName:"Inner diameter",sizes:inches(["2.25","2.4","2.5","2.6","2.75"])},
  Necklaces:{heading:"Necklace Details",focus:"chain length, clasp, pendant size",facts:"chain length, clasp, pendant size, stone, metal",sizeName:"Length",sizes:inches(range(14,24,2))},
  Pendants:{heading:"Pendant Details",focus:"pendant size, bail, whether a chain is included",facts:"pendant size, bail, chain included yes or no, stone, metal",sizeName:"Chain option",sizes:["Pendant only","With 16 in chain","With 18 in chain","With 20 in chain"]},
  Chains:{heading:"Chain Details",focus:"length, width, link style, clasp",facts:"length, width, link style, clasp, metal and purity",sizeName:"Length",sizes:inches(range(16,30,2))},
  Other:{heading:"Product Details",focus:"size and closure",facts:"size, closure, material",sizeName:"Size",sizes:[]}
};
export const categoryNames=Object.keys(CATEGORIES);
export const categoryInfo=name=>CATEGORIES[name]||CATEGORIES.Other;
// Categories that may legitimately name each other in a product name or title.
const families=[["Necklaces","Pendants","Chains"],["Bracelets","Bangles"]];
export const sameFamily=(a,b)=>a===b||families.some(f=>f.includes(a)&&f.includes(b));
