<script setup lang="ts">
import { reactive, ref, computed } from 'vue';
import * as S from '../lib/store';
import Icon from './Icon.vue';
import BottomSheet from './BottomSheet.vue';
import Btn from './Btn.vue';
import type { SubscriptionInfo } from '../lib/types';
const props = defineProps<{ edit?: SubscriptionInfo }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const name = ref(props.edit?.name || '');
const url = ref(props.edit?.url || '');
const tag = ref(''); const err = ref(''); const busy = ref(false);
function validUrl(u: string) { try { const x = new URL(u.trim()); return x.protocol === 'http:' || x.protocol === 'https:'; } catch { return false; } }
async function submit() {
  err.value = '';
  if (!validUrl(url.value)) { err.value = '请输入以 http:// 或 https:// 开头的有效订阅链接'; return; }
  if (!name.value.trim()) { err.value = '请填写订阅名称'; return; }
  if (!props.edit && /[:#\n\r]/.test(name.value.trim())) { err.value = '名称不能包含冒号、# 或换行'; return; }
  busy.value = true;
  const ok = props.edit ? await S.saveSubUrl(props.edit.name, url.value.trim()) : await S.createSub(name.value.trim(), url.value.trim(), tag.value.trim() || name.value.trim().slice(0, 2));
  busy.value = false;
  if (ok) emit('close'); else err.value = '保存失败，请检查链接格式或查看上方提示';
}
</script>
<template>
  <BottomSheet :title="edit ? `编辑「${edit.name}」` : '新增订阅'" subtitle="修改订阅地址只替换顶层 url 字段，不会误改 health-check 测速链接" @close="emit('close')">
    <div class="form-group"><label class="form-label">订阅名称</label><input class="form-input" v-model="name" :disabled="!!edit" placeholder="例如：机场A" /><div v-if="edit" class="form-hint">名称作为 YAML 键名不可直接改，避免破坏分组引用；如需改名请新增后删除旧项。</div></div>
    <div class="form-group"><label class="form-label">订阅链接</label><input class="form-input mono" v-model="url" placeholder="https://example.com/api/v1/subscribe?token=…" autocapitalize="off" autocorrect="off" /></div>
    <div v-if="!edit" class="form-group"><label class="form-label">节点前缀标签（可选）</label><input class="form-input" v-model="tag" placeholder="默认取名称前两字，例如：速" maxlength="4" /><div class="form-hint">将写入 override.additional-prefix，方便在节点列表里一眼认出机场来源。</div></div>
    <div v-if="err" class="form-error">{{ err }}</div>
    <div class="form-tip-card"><Icon name="info" :size="16" /><span>保存时会先用 mihomo -t 对覆写后的完整配置做预检，通过后才原子替换并热重载；若预检失败会自动保留原配置。</span></div>
    <template #footer><div class="sheet-footer-btns"><Btn variant="soft" size="lg" @click="emit('close')">取消</Btn><Btn variant="primary" size="lg" :loading="busy" @click="submit">{{ edit ? '保存并热重载' : '添加订阅' }}</Btn></div></template>
  </BottomSheet>
</template>
