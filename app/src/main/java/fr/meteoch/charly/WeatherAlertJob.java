package fr.meteoch.charly;

import android.Manifest;
import android.app.*;
import android.app.job.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class WeatherAlertJob extends JobService {
  private static final int ID=1904;
  private static final String CHANNEL="charly-weather";
  private volatile boolean cancelled;
  private static android.content.SharedPreferences prefs(Context c){return c.getSharedPreferences("weather-alerts",MODE_PRIVATE);}
  public static void configure(Context c,String raw){
    try {
      JSONObject cfg=new JSONObject(raw);
      String old=prefs(c).getString("config","");
      if(!old.equals(raw))prefs(c).edit().putString("config",raw).apply();
      JobScheduler scheduler=c.getSystemService(JobScheduler.class);
      if(!cfg.optBoolean("enabled")){scheduler.cancel(ID);return;}
      if(scheduler.getPendingJob(ID)==null){
        JobInfo info=new JobInfo.Builder(ID,new ComponentName(c,WeatherAlertJob.class))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(3*60*60*1000L).setPersisted(true).build();
        scheduler.schedule(info);
      }
    }catch(Exception ignored){}
  }
  @Override public boolean onStartJob(JobParameters p){
    cancelled=false;
    new Thread(()->{try{check();}catch(Exception ignored){}finally{if(!cancelled)jobFinished(p,false);}}).start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters p){cancelled=true;return true;}
  private static Object fetch(String url)throws Exception{
    HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
    c.setConnectTimeout(12000);c.setReadTimeout(15000);
    c.setRequestProperty("Accept","application/json");
    try{int code=c.getResponseCode();if(code<200||code>=300)throw new IOException("HTTP "+code);}catch(IOException e){c.disconnect();throw e;}
    try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
      byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>3000000)throw new IOException();out.write(b,0,n);}
      return new JSONTokener(new String(out.toByteArray(),StandardCharsets.UTF_8)).nextValue();
    }finally{c.disconnect();}
  }
  /** Les marqueurs « déjà notifié » expirent après 12 h : au-delà de 2 jours ils ne servent plus (la 2.3 les gardait à vie). */
  private void prune(long now){
    SharedPreferences.Editor e=null;
    for(Map.Entry<String,?> x:prefs(this).getAll().entrySet()){
      if(!x.getKey().startsWith("seen:"))continue;
      Object v=x.getValue();
      if(!(v instanceof Long)||now-(Long)v>2*86400){if(e==null)e=prefs(this).edit();e.remove(x.getKey());}
    }
    if(e!=null)e.apply();
  }
  private static double at(JSONObject h,String k,int i){JSONArray a=h.optJSONArray(k);return a==null?Double.NaN:a.optDouble(i,Double.NaN);}
  private void check() throws Exception{
    JSONObject cfg=new JSONObject(prefs(this).getString("config","{}"));
    if(!cfg.optBoolean("enabled"))return;
    if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return;
    JSONArray places=cfg.optJSONArray("places");if(places==null)return;
    long now=System.currentTimeMillis()/1000;ArrayList<String> messages=new ArrayList<>();
    prune(now);
    // 3.3 : seuils lus une fois (et non à chaque heure de chaque lieu), marqueurs « déjà notifié » écrits en une seule fois.
    final double windMax=cfg.optDouble("wind",65),rainMax=cfg.optDouble("rain",80),coldMax=cfg.optDouble("cold",0),heatMax=cfg.optDouble("heat",35);
    SharedPreferences.Editor seen=null;
    for(int start=0;start<places.length()&&!cancelled;start+=20){
      ArrayList<JSONObject> batch=new ArrayList<>();StringJoiner lat=new StringJoiner(","),lon=new StringJoiner(",");
      for(int i=start;i<Math.min(start+20,places.length());i++){
        JSONObject p=places.optJSONObject(i);if(p==null)continue;
        double a=p.optDouble("lat"),b=p.optDouble("lon");
        if(!Double.isFinite(a)||!Double.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180)continue;
        batch.add(p);lat.add(String.format(Locale.US,"%.4f",a));lon.add(String.format(Locale.US,"%.4f",b));
      }
      if(batch.isEmpty())continue;
      try{
        Object raw=fetch("https://api.open-meteo.com/v1/forecast?latitude="+lat+"&longitude="+lon+"&hourly=temperature_2m,wind_gusts_10m,precipitation_probability,weather_code&forecast_days=2&timezone=GMT&timeformat=unixtime");
        JSONArray arr=raw instanceof JSONArray?(JSONArray)raw:new JSONArray().put(raw);
        for(int j=0;j<batch.size();j++){
          JSONObject data=arr.optJSONObject(j);if(data==null)continue;
          JSONObject h=data.optJSONObject("hourly");if(h==null)continue;JSONArray time=h.optJSONArray("time");if(time==null)continue;
          Set<String> alerts=new LinkedHashSet<>();
          for(int i=0;i<time.length();i++){long t=time.optLong(i,0);if(t<now||t>now+86400)continue;
            double temp=at(h,"temperature_2m",i);
            if(at(h,"wind_gusts_10m",i)>=windMax)alerts.add("rafales");
            if(at(h,"precipitation_probability",i)>=rainMax)alerts.add("pluie probable");
            if(temp<=coldMax)alerts.add("froid");
            if(temp>=heatMax)alerts.add("chaleur");
            if(at(h,"weather_code",i)>=95)alerts.add("orages");
          }
          if(!alerts.isEmpty()){
            JSONObject place=batch.get(j);
            String token=place.optString("lat")+","+place.optString("lon")+":"+String.join(",",alerts);
            String key="seen:"+token;
            if(now-prefs(this).getLong(key,0)>=12*3600){messages.add(place.optString("name","Spot")+" : "+String.join(", ",alerts));if(seen==null)seen=prefs(this).edit();seen.putLong(key,now);}
          }
        }
      }catch(Exception ignored){}
    }
    if(seen!=null)seen.apply();
    if(cancelled||messages.isEmpty()||!new JSONObject(prefs(this).getString("config","{}")).optBoolean("enabled"))return;
    NotificationManager nm=getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Prévisions météo Charly",NotificationManager.IMPORTANCE_DEFAULT));
    Notification.InboxStyle style=new Notification.InboxStyle().setBigContentTitle("Prévisions · prochaines 24 h");
    for(int i=0;i<Math.min(messages.size(),6);i++)style.addLine(messages.get(i));
    if(messages.size()>6)style.setSummaryText("+"+(messages.size()-6)+" lieux");
    Intent intent=new Intent(this,MainActivity.class);
    PendingIntent pi=PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    // 3.5 : icône monochrome dédiée (l'icône de l'app, opaque, s'afficherait en carré blanc dans la barre d'état).
    int icon=getResources().getIdentifier("ic_notify","drawable",getPackageName());
    nm.notify(ID,new Notification.Builder(this,CHANNEL).setSmallIcon(icon!=0?icon:android.R.drawable.ic_dialog_info)
      .setContentTitle("Météo Charly · seuils dépassés").setContentText(messages.get(0)).setStyle(style).setContentIntent(pi).setAutoCancel(true).build());
  }
}
