//#region imports
import {
  Column,
  Index,
  PrimaryGeneratedColumn,
  TaonBaseEntity,
  TaonEntity,
  UpdateDateColumn,
} from 'taon/src';
//#endregion

@TaonEntity({
  className: 'TaonDirectConversationReadStateEntity',
  createTable: true,
})
export class TaonDirectConversationReadStateEntity extends TaonBaseEntity<TaonDirectConversationReadStateEntity> {
  @PrimaryGeneratedColumn()
  id: number;

  //#region @websql
  @Index()
  @Column({ type: 'integer' })
  //#endregion
  conversationId: number;

  //#region @websql
  @Index()
  @Column({ type: 'integer' })
  //#endregion
  participantId: number;

  //#region @websql
  @Column({ type: 'integer', default: 0 })
  //#endregion
  readCursor: number;

  //#region @websql
  @Column({ type: 'boolean', default: false })
  //#endregion
  manualUnread: boolean;

  @UpdateDateColumn()
  updatedAt: Date;
}
