import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, StreamableFile, UnsupportedMediaTypeException, UploadedFile, UseGuards, UseInterceptors, NotFoundException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createHash } from 'node:crypto';
import { Sessions, type SignedIn } from '../session';
import { FinanceScope } from '../finance/scope';
import { audit } from '../database';
type Upload = { buffer: Buffer; mimetype: string; originalname: string; size: number };
const metadata = { transactionId: true, filename: true, mime: true, byteLength: true, sha256: true, updatedAt: true } as const;
@Controller('workspaces/:workspaceId/transactions/:transactionId/receipt')
@UseGuards(Sessions)
export class ReceiptController {
  constructor(private readonly scope: FinanceScope) {}
  @Get('meta')
  meta(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('transactionId', ParseUUIDPipe) transactionId: string) {
    return this.scope.read(req.auth.userId, workspaceId, async tx => {
      if (!await tx.ledgerTransaction.findFirst({ where: { workspaceId, id: transactionId } })) throw new NotFoundException();
      return tx.receiptAttachment.findFirst({ where: { workspaceId, transactionId }, select: metadata });
    });
  }
  @Post() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024 * 1024, files: 1, fields: 0 } }))
  upload(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string, @UploadedFile() file?: Upload) {
    const buffer = file?.buffer;
    const png = !!buffer && buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = !!buffer && buffer.length >= 4 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    const webp = !!buffer && buffer.length >= 16 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    const mime = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
    if (!file || !buffer || !mime || file.mimetype !== mime) throw new UnsupportedMediaTypeException('Upload a PNG, JPEG or WebP image up to 1 MiB');
    return this.scope.write(req.auth.userId, workspaceId, async tx => {
      const transaction = await tx.ledgerTransaction.findFirst({ where: { workspaceId, id: transactionId, voidedAt: null } });
      if (!transaction) throw new NotFoundException();
      const data = { mime, filename: 'receipt.' + (png ? 'png' : jpeg ? 'jpg' : 'webp'), byteLength: buffer.length,
        sha256: createHash('sha256').update(buffer).digest('hex'), content: new Uint8Array(buffer) };
      const row = await tx.receiptAttachment.upsert({ where: { transactionId }, create: { transactionId, workspaceId, currency: transaction.currency, ...data }, update: data, select: metadata });
      await audit(tx, req.auth.userId, 'finance.receipt.saved');
      return row;
    });
  }
  @Get()
  async download(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('transactionId', ParseUUIDPipe) transactionId: string) {
    const file = await this.scope.read(req.auth.userId, workspaceId, tx => tx.receiptAttachment.findFirst({ where: { workspaceId, transactionId } }));
    if (!file) throw new NotFoundException();
    return new StreamableFile(Buffer.from(file.content), { type: file.mime, disposition: 'attachment; filename="' + file.filename + '"', length: file.byteLength });
  }
  @Delete() @HttpCode(204)
  remove(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('transactionId', ParseUUIDPipe) transactionId: string) {
    return this.scope.write(req.auth.userId, workspaceId, async tx => {
      if (!await tx.ledgerTransaction.findFirst({ where: { workspaceId, id: transactionId } })) throw new NotFoundException();
      await tx.receiptAttachment.deleteMany({ where: { workspaceId, transactionId } });
      await audit(tx, req.auth.userId, 'finance.receipt.deleted');
    });
  }
}
