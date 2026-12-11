export type CatId = 'mochi' | 'luna' | 'pip' | 'peepee' | 'coco';
export type OutfitId = 'none' | 'cap' | 'bow' | 'scarf' | 'beanie' | 'flowers';
export interface CatStyle {catId: CatId; outfit: OutfitId}
export const CATS: Record<CatId, {name: string; description: string; breed: string; asset: string; hasActivitySheets?: boolean}> = {
 mochi:{name:'Mochi',description:'The soft little daydreamer',breed:'Cream & ginger',asset:'cat-mochi-v2.webp'},
 luna:{name:'Luna',description:'A curious little night owl',breed:'Tuxedo kitten',asset:'cat-luna.webp'},
 pip:{name:'Pip',description:'Fluffy paws, serious notes',breed:'Silver longhair',asset:'cat-pip.webp'},
 peepee:{name:'PeePee',description:'Your bright-eyed study buddy',breed:'White & brown tabby',asset:'cat-peepee.webp',hasActivitySheets:true},
 coco:{name:'Coco',description:'A curious green-eyed companion',breed:'Brown tabby',asset:'cat-coco.webp',hasActivitySheets:true}
};
export const OUTFITS: Record<OutfitId, {name: string; column?: number}> = {none:{name:'Just my kitten'},cap:{name:'Graduation day'},bow:{name:'A little bow'},scarf:{name:'Cozy scarf',column:0},beanie:{name:'Sage beanie',column:1},flowers:{name:'Daisy crown',column:2}};
export interface Sprite {asset: string; frame: number; accessory?: boolean; original?: boolean}
// Accepts untrusted stored or remote values and always returns a valid style.
export function normalizeStyle(style: any): CatStyle {
 return {catId:Object.hasOwn(CATS,style?.catId)?style.catId:style?.fur==='silver'?'pip':'mochi',outfit:Object.hasOwn(OUTFITS,style?.outfit)?style.outfit:'none'};
}
export function wardrobeFrame(style: unknown): Sprite {const {catId,outfit}=normalizeStyle(style),extra=OUTFITS[outfit].column;return {asset:extra===undefined?CATS[catId].asset:`cat-${catId}-wardrobe.webp`,frame:extra??(outfit==='cap'?4:outfit==='bow'?5:0),accessory:extra!==undefined};}
export function companionFrame({catId='mochi',outfit='none',studying=false,listening=false,resting=false,reaction=0,temporary=false,activity=0}: Partial<CatStyle> & {studying?: boolean; listening?: boolean; resting?: boolean; reaction?: number; temporary?: boolean; activity?: number}): Sprite {
 const cat=CATS[catId]||CATS.mochi;
 // A reaction (pet, ball, treat, task done…) wins over any outfit for the kittens that have a reaction sheet.
 if(temporary&&cat.hasActivitySheets)return {asset:`cat-${catId}-reactions.webp`,frame:reaction};
 if(temporary&&catId==='mochi')return {asset:'mochi.webp',frame:reaction,original:true};
 const dressed=wardrobeFrame({catId,outfit});
 if(dressed.accessory&&!resting)return {...dressed,frame:dressed.frame+(studying?3:0),original:false};
 if (cat.hasActivitySheets && outfit === 'none') {
   if (studying && !temporary) return {asset:`cat-${catId}-study.webp`,frame:activity};
   const frame = temporary ? reaction : listening ? 2 : resting ? 4 : 0;
   return {asset:`cat-${catId}-reactions.webp`,frame};
 }
 if(catId==='mochi'&&outfit==='none')return {asset:studying?'study-cats.webp':'mochi.webp',frame:temporary?reaction:studying?activity:listening?2:resting?4:0,original:true};
 const frame=resting?3:outfit==='cap'?4:outfit==='bow'?5:listening?2:studying?1:temporary&&reaction===4?3:0;
 return {asset:cat.asset,frame,original:false};
}
// Draws a sprite frame on a cat element: the same crop rules for your cat and for friends' cats in a shared room.
export function paintSprite(element: HTMLElement, catId: CatId, sprite: Sprite, studying: boolean): void {
 const frame=sprite.frame;
 element.style.backgroundImage=`url('assets/${sprite.asset}')`;
 element.style.clipPath=CATS[catId].hasActivitySheets?'none':sprite.original?!studying&&frame===4?'inset(0 9% 0 0)':'none':!sprite.accessory&&frame===4?'polygon(15% 0,100% 0,100% 100%,0 100%,0 65%,15% 65%)':'inset(0 3% 0 3%)';
 element.style.backgroundPosition=`${(frame%3)*50}% ${Math.floor(frame/3)*100}%`;
}
