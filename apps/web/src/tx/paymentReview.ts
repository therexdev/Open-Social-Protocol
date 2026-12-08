import type {OperationJson} from "koilib";
export interface PaymentReview {kind:"membership"|"credits";id:string;amount:string;totalCents:number;expiresAt:number;label:string;operations:OperationJson[]}
