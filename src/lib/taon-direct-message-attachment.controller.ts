//#region imports
import { Translation } from '@taon-dev/i18n/src';
import {
  TaonAuthContextRepository,
  TaonSessionCoreGroups,
  TaonSessionProvider,
  TaonSessionRepository,
} from '@taon-dev/session/src';
import {
  ClassHelpers,
  ExpressRequest,
  ExpressResponse,
  GET,
  DELETE,
  HttpStatusEnum,
  Models,
  Query,
  Taon,
  TaonBaseStorageController,
  TaonController,
  TaonStorageObject,
  TaonUploadedFile,
  getStatusCode,
} from 'taon/src';
import { UtilsJwt } from 'tnp-core/src';

import { TaonDirectConversationEntity } from './taon-direct-conversation.entity';
import { TaonDirectMessageAttachmentEntity } from './taon-direct-message-attachment.entity';
import { TaonDirectMessageEntity } from './taon-direct-message.entity';
//#endregion

interface MessageAttachmentQuery {
  conversationId?: number;
  messageId?: number;
}

@TaonController<TaonDirectMessageAttachmentController>({
  className: 'TaonDirectMessageAttachmentController',
  allowedMethods: [
    'uploadFormDataToServer',
    'download',
    'getPrivateUrl',
    'delete',
    'exists',
    'listAttachments',
    'removeAttachment',
  ],
})
export class TaonDirectMessageAttachmentController extends TaonBaseStorageController<MessageAttachmentQuery> {
  private readonly session = this.inject(TaonSessionRepository);

  private readonly auth = this.inject(TaonAuthContextRepository);

  private readonly sessionProvider = this.inject(TaonSessionProvider);

  private repo<T>(entity: new () => T) {
    return this.ctx.connection.manager.getRepository(entity as any);
  }

  private async current(req: any) {
    //#region @websqlFunc
    await this.session.throwIfNotAuthenticated({ req });
    const context = await this.auth.getContext(req.userId, req.sessionId);
    return {
      id: Number(req.userId),
      isAdmin:
        !!context?.isSuperUser ||
        !!context?.isInGroup(TaonSessionCoreGroups.Administrator),
    };
    //#endregion
  }

  private async authorizedConversation(
    conversationId: number,
    req: ExpressRequest,
    t?: Translation,
  ) {
    const current = await this.current(req);
    const conversation = await this.repo(TaonDirectConversationEntity).findOne({
      where: { id: conversationId },
    });
    if (!conversation)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.NOT_FOUND),
        message:
          t?.gettext('Conversation not found.') || 'Conversation not found.',
      });
    if (!current.isAdmin && conversation.clientId !== current.id)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.FORBIDDEN),
        message:
          t?.gettext('Conversation access denied.') ||
          'Conversation access denied.',
      });
    return { conversation, current };
  }

  protected async beforeEachRequest({
    req,
    res,
    methodConfig,
    t,
  }: Models.TaonCtrlBeforeEachRequestParams<TaonDirectMessageAttachmentController>): Promise<void> {
    // `download` is authorized by a short-lived signed storage token
    // (created only for users authorized for the conversation), so it can
    // be loaded by <img>/<video> tags without session headers.
    if (methodConfig.methodName === 'download') return;
    await this.session.throwIfNotAuthenticated({ req, res });

    const conversationId = Number(req.query?.conversationId);
    if (conversationId > 0)
      await this.authorizedConversation(conversationId, req, t);
    const key = typeof req.query?.key === 'string' ? req.query.key : '';
    if (key) {
      const attachment = await this.repo(
        TaonDirectMessageAttachmentEntity,
      ).findOne({ where: { storageKey: key } });
      if (!attachment)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.NOT_FOUND),
          message: 'Attachment not found.',
        });
      const message = await this.repo(TaonDirectMessageEntity).findOne({
        where: { id: attachment.messageId },
      });
      if (!message)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.NOT_FOUND),
          message: 'Message not found.',
        });
      await this.authorizedConversation(message.conversationId, req);
    }
  }

  protected async handleUploadFiles(
    files: TaonUploadedFile[],
    queryParams?: MessageAttachmentQuery,
    req?: ExpressRequest,
    res?: ExpressResponse,
  ): Promise<TaonStorageObject[]> {
    if (!req)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.BAD_REQUEST),
        message: 'Upload request context is required.',
      });
    if (!files.length || files.length > 10)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.BAD_REQUEST),
        message: 'Between 1 and 10 attachments are allowed.',
      });
    const conversationId = Number(queryParams?.conversationId);
    await this.authorizedConversation(conversationId, req);
    const objects = await super.handleUploadFiles(
      files.map(file => {
        file.originalFileName = file.fileName;
        file.fileName = `${crypto.randomUUID()}__${file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        return file;
      }),
      queryParams,
      req,
      res,
    );
    const attachmentRepo = this.repo(TaonDirectMessageAttachmentEntity);
    const { current } = await this.authorizedConversation(conversationId, req);
    for (let i = 0; i < objects.length; i++) {
      const object = objects[i];
      const file = files[i];
      await attachmentRepo.save(
        attachmentRepo.create({
          messageId: 0,
          conversationId,
          uploadedBy: current.id,
          storageKey: object.key,
          fileName: file.originalFileName || file.fileName,
          mimeType: (file as any).mimeType || (file as any).type || null,
          sizeBytes:
            Number((object as any).size) || Number((file as any).size) || null,
        }),
      );
    }
    return Promise.all(
      objects.map(async object => {
        const token = await this.createStorageDownloadToken({
          key: object.key,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
        return {
          ...object,
          downloadUrl: this.buildStorageDownloadUrl({
            req,
            key: object.key,
            private: true,
            token,
            download: true,
          }),
        };
      }),
    );
  }

  @GET()
  listAttachments(
    @Query('conversationId') conversationId: number,
  ): Taon.Response<TaonDirectMessageAttachmentEntity[]> {
    return async (req, res, { t }) => {
      await this.authorizedConversation(Number(conversationId), req, t);
      const messages = await this.repo(TaonDirectMessageEntity).find({
        where: { conversationId: Number(conversationId), deletedAt: null },
      });
      const ids = messages.map((m: any) => m.id);
      if (!ids.length) return [] as any;
      return this.repo(TaonDirectMessageAttachmentEntity)
        .createQueryBuilder('attachment')
        .where('attachment.messageId IN (:...ids)', { ids })
        .getMany() as any;
    };
  }

  @DELETE()
  removeAttachment(@Query('key') key: string): Taon.Response<boolean> {
    return async (req, res, { t }) => {
      const attachment = await this.repo(
        TaonDirectMessageAttachmentEntity,
      ).findOne({ where: { storageKey: key } });
      if (!attachment)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.NOT_FOUND),
          message: t.gettext('Attachment not found.'),
        });
      const message = await this.repo(TaonDirectMessageEntity).findOne({
        where: { id: attachment.messageId },
      });
      if (!message)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.NOT_FOUND),
          message: t.gettext('Message not found.'),
        });
      const { current } = await this.authorizedConversation(
        message.conversationId,
        req,
        t,
      );
      if (message.senderId !== current.id)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.FORBIDDEN),
          message: t.gettext('You cannot remove another user attachment.'),
        });
      await this.repo(TaonDirectMessageAttachmentEntity).delete({
        id: attachment.id,
      });
      if (await this.storageObjectExists(key))
        await Taon.getResponseValue(this.delete(key));
      return true;
    };
  }

  afterFileUploadHook(): void {}

  async isPublicStorageKey(): Promise<boolean> {
    return false;
  }

  buildStorageDownloadUrl(options: {
    req: ExpressRequest;
    key: string;
    private: boolean;
    token?: string;
    download?: boolean;
  }): string {
    const url = new URL(this.getThisControllerMethodFullUrl('download'));
    url.search = '';
    url.searchParams.set('key', options.key);
    if (options.download) url.searchParams.set('download', 'true');
    if (options.token) url.searchParams.set('token', options.token);
    const isLocalhost =
      this.ctx.frontendHostUri.origin.includes('://localhost:');
    return (
      `${isLocalhost ? this.ctx.uri.origin : this.ctx.frontendHostUri.origin}` +
      `${url.pathname}${url.search}`
    );
  }

  async createStorageDownloadToken(options: {
    key: string;
    expiresAt: number;
  }): Promise<string> {
    const expiresInSeconds = Math.floor(
      (options.expiresAt - Date.now()) / 1000,
    );
    return UtilsJwt.sign(
      {
        storageController: ClassHelpers.getName(this),
        key: options.key,
        expiresAt: options.expiresAt,
      },
      this.sessionProvider.cookies.ACCESS_TOKEN_SECRET,
      { expiresIn: expiresInSeconds },
    );
  }

  protected async verifyStorageDownloadToken(options: {
    key: string;
    token: string;
  }): Promise<boolean> {
    try {
      const payload = await UtilsJwt.verify(
        options.token,
        this.sessionProvider.cookies.ACCESS_TOKEN_SECRET,
      );
      return (
        payload.storageController === ClassHelpers.getName(this) &&
        payload.key === options.key &&
        typeof payload.expiresAt === 'number' &&
        payload.expiresAt > Date.now()
      );
    } catch {
      return false;
    }
  }
}
