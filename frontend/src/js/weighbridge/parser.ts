// OCR output is untrusted text. Values are suggestions; ambiguous duplicates stay blank.
export function parseWeight(raw: string): string | null {
    let value = raw.replace(/\s|kg/gi, '').trim();
    if (!/^\d[\d.,]*$/.test(value)) return null;
    if (value.includes(',') && value.includes('.')) {
        const decimal = value.lastIndexOf(',') > value.lastIndexOf('.') ? ',' : '.';
        value = value.replace(decimal === ',' ? /\./g : /,/g, '').replace(',', '.');
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(value)) value = value.replace(/[.,]/g, '');
    else value = value.replace(',', '.');
    return /^\d+(\.\d{1,3})?$/.test(value) && Number(value) <= 10000000 ? value : null;
}
const labels:Record<string,string>={
    numero_unidad:'(?:N[Oº°.]?\\.?\\s*(?:DE\\s*)?)?UNIDAD',
    folio_bascula:'(?:FOLIO(?:\\s+(?:DE\\s+)?BASCULA)?|TICKET)',
    placas:'PLACAS(?:\\s+(?:TRACTOR|TRACTOCAMION))?',
    origen_destino:'(?:ORIGEN\\s*[/\\-]\\s*DESTINO|ORIGEN|DESTINO)',
    transportista:'(?:TRANSPORTISTA|LINEA(?:\\s+TRANSPORTISTA)?)',
    conductor:'(?:NOMBRE(?:\\s+DEL?\\s+(?:CONDUCTOR|OPERADOR|CHOFER))?|CONDUCTOR|OPERADOR|CHOFER)',
    cliente_proveedor:'(?:CLIENTE(?:\\s*[/\\-]?\\s*PROVEEDOR)?|PROVEEDOR)',
    producto:'PRODUCTO(?:S)?',observaciones:'(?:OBSERVACIONES|OBS\\.?|PLACAS\\s+CAJA)',
    peso_bruto_kg:'(?:PESO\\s+)?BRUTO',peso_tara_kg:'(?:PESO\\s+)?TARA',
    peso_neto_kg:'(?:PESO\\s+)?NETO',peso_remisiones_kg:'(?:PESO\\s+)?REMISION(?:ES)?',
    fecha_entrada:'(?:FECHA(?:\\s+DE)?\\s+ENTRADA|FECHA)',fecha_salida:'FECHA(?:\\s+DE)?\\s+SALIDA',
    hora_entrada:'HORA(?:\\s+DE)?\\s+ENTRADA',hora_salida:'HORA(?:\\s+DE)?\\s+SALIDA',
};
// AM/PM on printed Spanish tickets often has spaces and dots ("12:14:59p. m.").
function parseTime(raw:string):string|null{
    const m=raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\s*\.?\s*m\.?)?$/i);
    if(!m||Number(m[2])>59||(m[3]&&Number(m[3])>59))return null;
    let hour=Number(m[1]);
    if(m[4]){if(hour<1||hour>12)return null;hour=hour%12+(/^p/i.test(m[4])?12:0);}
    else if(hour>23)return null;
    return String(hour).padStart(2,'0')+':'+m[2]+(m[3]?':'+m[3]:'');
}
function parseDate(raw:string):string|null{
    const m=raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
    const value=m?`${m[3].length===2?'20'+m[3]:m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:raw;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const date=new Date(value+'T00:00:00Z');
    return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value?value:null;
}
export function parseTicketText(text:string):Record<string,string>{
    if(/ASIPONA/i.test(text)&&/PAJARITOS/i.test(text)){
        // Keep the printed red reference distinct from the scale ticket ID.
        text=text.replace(/[¦|]/g,':').replace(/^ *FOLIO +(ROJO|IMPRESO).*$/gim,'').replace(/FOLIO +N[°º.] *[:#]? */gi,'FOLIO: ');
    }
    text=text.normalize('NFC');const normalized=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const matches:{field:string;start:number;valueStart:number}[]=[];
    for(const [field,label]of Object.entries(labels)){
        const units=field.startsWith('peso_')?'(?:[ \\t]*\\(?KG\\)?)?':'';
        const pattern=new RegExp('(^|[\\s;|])(?:'+label+')'+units+'(?:[ \\t]*[:;#=+>\\-]+[ \\t]*|[ \\t]+|[ \\t]*\\n[ \\t]*)','gim');
        for(const m of normalized.matchAll(pattern))matches.push({field,start:m.index!+m[1].length,valueStart:m.index!+m[0].length});
    }
    // Prefer full labels such as PLACAS CAJA over the shorter PLACAS match.
    const ordered=matches.sort((a,b)=>a.start-b.start||b.valueStart-a.valueStart).filter((m,i,a)=>!i||m.start!==a[i-1].start);
    const candidates=new Map<string,Set<string>>();
    const add=(field:string,value:string)=>{
        const values=candidates.get(field)??new Set<string>();values.add(value);candidates.set(field,values);
    };
    for(let i=0;i<ordered.length;i++){
        const token=ordered[i];if(i&&token.start<ordered[i-1].valueStart)continue;
        // A standalone CLIENTE on these tickets labels the signature/footer.
        if(token.field==='cliente_proveedor'&&/^CLIENTE[ \t]*(?:\r?\n|$)/i.test(text.slice(token.start)))continue;
        const end=ordered[i+1]?.start??text.length;
        // The central ticket block ends before signatures, scale branding and footer.
        // Text fields can continue across lines; identifiers, dates and weights use one line.
        const lines=text.slice(token.valueStart,end).trim().split(/\r?\n/);
        const footer=lines.findIndex(line=>/^(?:[;|<>\s]*)(?:B[AÁ]SCULA\s+\d+|CLIENTE|FIRMA(?:\s+.*)?|CHOFER\s+UNIDAD|ADMINISTRACI[OÓ]N\s+DEL\s+SISTEMA.*)\s*$/i.test(line));
        const content=(footer<0?lines:lines.slice(0,footer));
        let value=(['observaciones','producto','conductor','cliente_proveedor'].includes(token.field)?content.filter(line=>!/^\s*[;|<>+=_*—–-]*\s*$/.test(line)).join(' '):content[0]??'')
            .replace(/\s+/g,' ').replace(/^[\s;:+>#=]+/,'').replace(/[;|]+$/,'').trim();
        if(!value)continue;
        // "Ticket Salida" and "Chofer Unidad" are headings, not field values.
        if(token.field==='folio_bascula'&&/^(?:SALIDA|ENTRADA|MATERIAL RECIBIDO)\b/i.test(value))continue;
        if(token.field==='conductor'&&/^UNIDAD\b/i.test(value))continue;
        if(token.field.startsWith('peso_')){
            const number=value.match(/^([\d., ]+)(?:KGS?\b|$)/i)?.[1];const parsed=number?parseWeight(number):null;
            if(!parsed)continue;value=parsed;
        }else if(token.field.startsWith('fecha_')){
            const combined=value.match(/^(\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/);
            if(!combined)continue;
            const date=parseDate(combined[1]),time=combined[2]?parseTime(combined[2]):null;
            if(!date||(combined[2]&&!time))continue;
            value=date;if(time)add(token.field.replace('fecha_','hora_'),time);
        }else if(token.field.startsWith('hora_')){
            const time=parseTime(value);if(!time)continue;value=time;
        }else if(token.field==='numero_unidad'){
            if(!/^\d+$/.test(value))continue;
        }else if(!value||value.length>(['folio_bascula','placas'].includes(token.field)?80:token.field==='observaciones'?2000:180))continue;
        if(['folio_bascula','placas','conductor'].includes(token.field)&&/[?\uFFFD]/.test(value))continue;
        add(token.field,value);
    }
    return Object.fromEntries([...candidates].filter(([,values])=>values.size===1).map(([field,values])=>[field,[...values][0]]));
}
