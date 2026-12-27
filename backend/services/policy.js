export const pendingStates=['queued','offered','accepted','cancel_requested'];
export const needsReview=['uncertain','unverified','partial','failed','overdispensed'];
export function cancelPending(c,at){
 if(!pendingStates.includes(c.state))return false;
 if(c.offeredAt)c.cancelRequestedAt=at;
 c.state='cancelled';c.finishedAt=at;c.reason='Medication changed or removed';
 return true;
}
export function editableCount(m,input){
 if(input.expectedVersion!==undefined && input.expectedVersion!==m.version)return null;
 if(input.keepStock)return m.remaining;
 if(input.expectedRemaining!==undefined && input.expectedRemaining!==m.remaining)return null;
 return input.remaining;
}
export function canStart(c,slot,at){
 return c.state==='accepted' && c.acceptedAt && at>=c.scheduledAt && at<c.expiresAt &&
   slot?.active && slot.version===c.version && slot.acknowledgedVersion===c.version &&
   slot.pillId===String(c.medicationId);
}
// Apply only the part of a confirmed quantity not already counted by the device.
export function confirmReceipt(c,m){
 const debit=c.debited??(c.stockUncertain?0:(c.detected||0));
 const delta=c.requested-debit;
 if(delta<0 || m.remaining<delta || (m.stockResetAt && m.stockResetAt>c.scheduledAt))return false;
 m.remaining-=delta;c.debited=c.requested;
 return true;
}
export function devicePayload(c){
 return {commandId:String(c._id),pillId:String(c.medicationId),pillName:c.pillName,compartment:c.compartment,
 configurationVersion:c.version,pillsToDispense:c.requested,executionTime:c.scheduledAt,expirationTime:c.expiresAt,
 groupId:c.scheduledAt.toISOString()};
}
