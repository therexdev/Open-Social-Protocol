"use strict";
const USD=100000000n;
function uint(value){const n=BigInt(value);if(n<0n||n>=1n<<64n)throw Error("Amount exceeds uint64");return n;}
function limits(price){const p=uint(price);if(!p)throw Error("Positive price required");const usd=1000n*USD;return {maxPurchaseUsdAtoms:String(usd),maxPurchaseKoinAtoms:String(uint(usd*USD/p))};}
module.exports={uint,limits,VERSION:1};
