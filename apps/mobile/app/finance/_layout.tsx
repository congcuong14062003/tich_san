import { Stack } from 'expo-router';
import { color } from '../../src/ui';
export default function FinanceLayout(){return <Stack screenOptions={{headerTitle:'Tài chính',headerBackTitle:'Quay lại',headerTintColor:color.ink,headerStyle:{backgroundColor:color.bg},headerShadowVisible:false}}/>;}
