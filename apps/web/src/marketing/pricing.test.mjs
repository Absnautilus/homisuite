import {test} from 'node:test'
import assert from 'node:assert/strict'
import {totals,validation,emptyTier,rates} from './pricing.ts'
const a={...emptyTier(),to:'30',monthly:'100',annual:'1000',clients:'2',prepaid:'3'}
test('mensili e annuali anticipati restano distinti',()=>{
 assert.deepEqual(totals([a]),{hotels:5,year:540000,first:320000,month:45000})
 assert.equal(totals([a,{...emptyTier('31'),clients:'1',monthly:'19.99'}]).year,563988)
})
test('estremi inclusivi e ultima fascia aperta',()=>{
 assert.ok(validation([a,emptyTier('30')]))
 assert.equal(validation([a,emptyTier('31')]),'')
 assert.ok(validation([{...a,to:'0'}]))
 assert.ok(validation([{...a,clients:'1.2'}]))
 assert.ok(validation([{...a,annual:''}]))
 assert.equal(validation([{...a,annual:'0'}]),'')
 assert.equal(rates({p:120})[0].monthly,'120')
})
