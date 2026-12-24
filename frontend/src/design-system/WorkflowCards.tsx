import { Reorder, motion, useDragControls, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripVertical, RotateCcw, FileText, FolderOpen, Info, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentPropsWithRef, type ReactNode } from "react";
import { Button } from "./Button";
import { Disclosure } from "./Disclosure";
import styles from "./WorkflowCards.module.css";

export function ExpandableCard({title,summary,children,className="",...props}:{title:string;summary?:string;children:ReactNode} & Omit<ComponentPropsWithRef<"details">,"title"|"children">) {
  return <Disclosure {...props} className={`${styles.card} ${styles.expandable} ${className}`} showAction={false}><summary><span className={styles.symbol} aria-hidden="true"><FolderOpen size={22}/></span><span className={styles.heading}>{title}{summary&&<span className={styles.description}>{summary}</span>}</span><Plus className={styles.expandIcon} size={20} aria-hidden="true"/></summary><div className={styles.details}>{children}</div></Disclosure>;
}

/** Front/back is supplementary explanation, never the only location of a business warning. */
export function FlipCard({title,front,back}:{title:string;front:ReactNode;back:ReactNode}) {
  const [flipped,setFlipped]=useState(false);const id=useId();
  return <section className={styles.card} aria-label={title}><header className={styles.cardHeading}><span className={styles.symbol} aria-hidden="true"><RotateCcw size={22}/></span><h3>{title}</h3></header>
    <div className={styles.flip} data-flipped={flipped}><div className={styles.flipInner} id={id}><div className={styles.face} aria-hidden={flipped} inert={flipped}>{front}</div><div className={`${styles.face} ${styles.back}`} aria-hidden={!flipped} inert={!flipped}>{back}</div></div></div>
    <div className={styles.footer}><Button className={styles.textButton} variant="quiet" icon={<RotateCcw size={16}/>} aria-controls={id} aria-pressed={flipped} onClick={()=>setFlipped(!flipped)}>{flipped?"返回概览":"查看操作说明"}</Button></div>
  </section>;
}

export type WorkflowCardItem={id:string;title:string;description:string;icon?:ReactNode};
export function CardRail({label,items}:{label:string;items:WorkflowCardItem[]}) {
  const ref=useRef<HTMLDivElement>(null);const reduce=useReducedMotion();const [edges,setEdges]=useState({first:true,last:false});const id=useId();
  function measure(){const el=ref.current;if(el)setEdges({first:el.scrollLeft<=1,last:el.scrollLeft+el.clientWidth>=el.scrollWidth-1});}
  useEffect(()=>{const node=ref.current;if(!node)return;const observer=new ResizeObserver(measure);observer.observe(node);measure();return()=>observer.disconnect();},[items]);
  function scroll(direction:number){ref.current?.scrollBy({left:direction*ref.current.clientWidth,behavior:reduce?"instant":"smooth"});}
  return <section className={styles.railSection} aria-label={label}><header className={styles.header}><h3>{label}</h3><div className={styles.inline}><Button className={styles.iconButton} variant="quiet" aria-label={`上一组${label}`} aria-controls={id} disabled={edges.first} icon={<ArrowLeft size={16}/>} onClick={()=>scroll(-1)}/><Button className={styles.iconButton} variant="quiet" aria-label={`下一组${label}`} aria-controls={id} disabled={edges.last} icon={<ArrowRight size={16}/>} onClick={()=>scroll(1)}/></div></header>
    <div id={id} ref={ref} className={styles.rail} onScroll={measure} tabIndex={0} aria-label={`${label}卡片`} role="group">{items.map(item=><article key={item.id} className={`${styles.card} ${styles.railCard}`}><span className={styles.symbol} aria-hidden="true">{item.icon||<FileText size={22}/>}</span><h4>{item.title}</h4><p>{item.description}</p></article>)}</div>
  </section>;
}

/** Dismissing optional tips never dismisses a blocking issue or changes business state. */
export function HintStack({items,onDismiss}:{items:WorkflowCardItem[];onDismiss:(id:string)=>void}) {
  const reduce=useReducedMotion();const current=items[0];
  return <section className={styles.stackSection} aria-label="可稍后阅读的提示"><header className={styles.header}><h3>操作小贴士</h3><span aria-live="polite">剩余 {items.length} 条</span></header>
    {current?<motion.article key={current.id} className={`${styles.card} ${styles.stackCard}`} drag={reduce?false:"x"} dragConstraints={{left:0,right:0}} dragElastic={0.5} dragSnapToOrigin onDragEnd={(_,info)=>{if(Math.abs(info.offset.x)>90)onDismiss(current.id);}}>
      <div className={styles.cardHeading}><span className={styles.symbol} aria-hidden="true"><Info size={22}/></span><h4>{current.title}</h4></div><p>{current.description}</p><Button className={styles.textButton} variant="quiet" onClick={()=>onDismiss(current.id)}>稍后再看</Button>
    </motion.article>:<p role="status">提示已收起，可随时恢复。</p>}
  </section>;
}

export function SortableCardList({items,onReorder,disabled=false}:{items:WorkflowCardItem[];onReorder:(items:WorkflowCardItem[])=>void;disabled?:boolean}) {
  const reduce=useReducedMotion();
  function move(index:number,delta:number){const next=[...items];[next[index],next[index+delta]]=[next[index+delta]!,next[index]!];onReorder(next);}
  return <section aria-label="卡片展示顺序"><h3 className={styles.sectionTitle}>调整展示顺序</h3><Reorder.Group as="ol" axis="y" values={items} onReorder={value=>{if(!disabled)onReorder(value);}} className={styles.sortList}>{items.map((item,index)=><SortableItem key={item.id} item={item} disabled={disabled} reduce={!!reduce} first={index===0} last={index===items.length-1} move={delta=>move(index,delta)}/>)}</Reorder.Group></section>;
}
function SortableItem({item,disabled,reduce,first,last,move}:{item:WorkflowCardItem;disabled:boolean;reduce:boolean;first:boolean;last:boolean;move:(delta:number)=>void}) {
  const controls=useDragControls();
  return <Reorder.Item value={item} dragListener={false} dragControls={controls} layout="position" transition={reduce?{duration:0}:undefined} className={`${styles.card} ${styles.sortCard}`}>
    <Button variant="quiet" className={`${styles.handle} ${styles.iconButton}`} aria-label={`拖动${item.title}`} disabled={disabled} icon={<GripVertical size={18}/>} onPointerDown={event=>{if(!disabled)controls.start(event);}}/>
    <div className={styles.sortCopy}><strong>{item.title}</strong><p>{item.description}</p></div><div className={styles.inline}><Button className={styles.iconButton} variant="quiet" aria-label={`上移${item.title}`} disabled={disabled||first} icon={<ArrowUp size={16}/>} onClick={()=>move(-1)}/><Button className={styles.iconButton} variant="quiet" aria-label={`下移${item.title}`} disabled={disabled||last} icon={<ArrowDown size={16}/>} onClick={()=>move(1)}/></div>
  </Reorder.Item>;
}
