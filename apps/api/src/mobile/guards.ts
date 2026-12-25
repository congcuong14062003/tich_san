import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { SignedIn } from '../session';
@Injectable()
export class NativeSession implements CanActivate {
 canActivate(context: ExecutionContext) {
  if(context.switchToHttp().getRequest<SignedIn>().auth?.channel!=='MOBILE')throw new ForbiddenException();
  return true;
 }
}
@Injectable()
export class NativeTransport implements CanActivate {
 canActivate(context: ExecutionContext) {
  const {headers}=context.switchToHttp().getRequest<SignedIn>();
  if(headers.origin!==undefined||headers.cookie!==undefined)throw new ForbiddenException();
  return true;
 }
}
