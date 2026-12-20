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
  private static final String CHANNEL="charly-weather",CHANNEL_QUIET="charly-weather-night",GROUP="charly-alerts";
  static final String EXTRA_PLACE="charly-alert-place";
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
  /** 4.7 (#99) : une alerte détaillée — quoi, combien (pic sur 24 h), à partir de quand. */
  private static final class Hit{final String type;long first;double peak;Hit(String type,long first,double v){this.type=type;this.first=first;peak=v;}}
  private static void hit(Map<String,Hit> m,String type,long t,double v,boolean low){
    Hit x=m.get(type);
    if(x==null)m.put(type,new Hit(type,t,v));
    else if(low?v<x.peak:v>x.peak)x.peak=v;
  }
  /** « dès 14 h », « dès demain 3 h » ou « maintenant », en heure du téléphone. */
  static String when(Context x,long t,long now){
    if(t<=now+1800)return Texts.get(x,"when.now","maintenant");
    Calendar c=Calendar.getInstance(),n=Calendar.getInstance();c.setTimeInMillis(t*1000);n.setTimeInMillis(now*1000);
    boolean today=c.get(Calendar.DAY_OF_YEAR)==n.get(Calendar.DAY_OF_YEAR)&&c.get(Calendar.YEAR)==n.get(Calendar.YEAR);
    String h=Texts.get(x,"hour","{h} h","h",c.get(Calendar.HOUR_OF_DAY));
    return today?Texts.get(x,"when.today","dès {h}","h",h):Texts.get(x,"when.tomorrow","dès demain {h}","h",h);
  }
  private static String text(Context c,Hit x,long now){
    String w=when(c,x.first,now),v=" "+Math.round(x.peak);
    switch(x.type){
      case "wind":return Texts.get(c,"kind.wind","rafales")+v+" km/h "+w;
      case "rain":return Texts.get(c,"kind.rain","pluie")+v+" % "+w;
      case "cold":return Texts.get(c,"kind.cold","froid")+v+" °C "+w;
      case "heat":return Texts.get(c,"kind.heat","chaleur")+v+" °C "+w;
      default:return Texts.get(c,"kind.storm","orages")+" "+w;
    }
  }
  /** 4.7 (#99) : la nuit (22 h – 7 h), seule une alerte imminente (orage ou rafales dans les 6 h) fait du bruit. */
  static boolean quietHours(long now){Calendar c=Calendar.getInstance();c.setTimeInMillis(now*1000);int h=c.get(Calendar.HOUR_OF_DAY);return h>=22||h<7;}
  private static boolean urgent(Hit x,long now){return ("storm".equals(x.type)||"wind".equals(x.type))&&x.first<=now+6*3600;}
  static void channels(Context c,NotificationManager nm){
    NotificationChannel loud=new NotificationChannel(CHANNEL,Texts.get(c,"channel.alerts","Alertes météo"),NotificationManager.IMPORTANCE_DEFAULT);
    loud.setDescription(Texts.get(c,"channel.alertsDesc","Seuils dépassés sur tes spots, et alertes imminentes la nuit."));
    NotificationChannel quiet=new NotificationChannel(CHANNEL_QUIET,Texts.get(c,"channel.night","Alertes météo de nuit (silencieuses)"),NotificationManager.IMPORTANCE_LOW);
    quiet.setDescription(Texts.get(c,"channel.nightDesc","Entre 22 h et 7 h, sans son ni vibration, sauf alerte imminente."));
    nm.createNotificationChannel(loud);nm.createNotificationChannel(quiet);
  }
  /** #81 : canaux déjà créés renommés dans la langue de l'appli (Android garde leurs réglages). */
  static void renameChannels(Context c){
    try{NotificationManager nm=c.getSystemService(NotificationManager.class);if(nm.getNotificationChannel(CHANNEL)!=null)channels(c,nm);}catch(Exception ignored){}
  }
  private static int icon(Context c){int i=c.getResources().getIdentifier("ic_notify","drawable",c.getPackageName());return i!=0?i:android.R.drawable.ic_dialog_info;}
  /** Toucher la notification rouvre l'app existante et lui confie le lieu (lu par takeAlertSpot). */
  private static PendingIntent open(Context c,int code,JSONObject place){
    Intent i=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
    if(place!=null)i.putExtra(EXTRA_PLACE,place.toString());
    return PendingIntent.getActivity(c,code,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
  }
  /** Bouton « Tester une notification » : faux si Android bloque les notifications de l'app. */
  static boolean test(Context c){
    NotificationManager nm=c.getSystemService(NotificationManager.class);
    if(!nm.areNotificationsEnabled())return false;
    channels(c,nm);
    nm.notify(ID+1,new Notification.Builder(c,CHANNEL).setSmallIcon(icon(c)).setContentTitle(Texts.get(c,"test.title","Météo Charly · test"))
      .setContentText(Texts.get(c,"test.text","Les alertes météo arrivent bien sur ce téléphone.")).setContentIntent(open(c,ID+1,null)).setAutoCancel(true).build());
    return true;
  }
  /** État lu par l'écran Alertes : notifications permises, vérification planifiée, dernières vérification et alerte. */
  static String state(Context c){
    try{
      SharedPreferences p=prefs(c);
      return new JSONObject().put("notifications",c.getSystemService(NotificationManager.class).areNotificationsEnabled())
        .put("scheduled",c.getSystemService(JobScheduler.class).getPendingJob(ID)!=null)
        .put("lastCheck",p.getLong("lastCheck",0)).put("lastSent",p.getLong("lastSent",0)).put("lastText",p.getString("lastText","")).toString();
    }catch(Exception e){return "{}";}
  }
  private String name(JSONObject place){return place.optString("name",Texts.get(this,"spot","Spot"));}
  /** « Spot : rafales 70 km/h dès 14 h » */
  private String line(JSONObject place,String text){return Texts.get(this,"alerts.line","{name} : {text}","name",name(place),"text",text);}
  private void check() throws Exception{
    JSONObject cfg=new JSONObject(prefs(this).getString("config","{}"));
    if(!cfg.optBoolean("enabled"))return;
    NotificationManager nm=getSystemService(NotificationManager.class);
    if(!nm.areNotificationsEnabled())return;
    JSONArray places=cfg.optJSONArray("places");if(places==null)return;
    long now=System.currentTimeMillis()/1000;
    prune(now);
    // 3.3 : seuils lus une fois (et non à chaque heure de chaque lieu), marqueurs « déjà notifié » écrits en une seule fois.
    final double windMax=cfg.optDouble("wind",65),rainMax=cfg.optDouble("rain",80),coldMax=cfg.optDouble("cold",0),heatMax=cfg.optDouble("heat",35);
    SharedPreferences.Editor seen=null;
    ArrayList<JSONObject> hitPlaces=new ArrayList<>();ArrayList<String> lines=new ArrayList<>();
    boolean loud=!quietHours(now),checked=false;
    for(int start=0;start<places.length()&&!cancelled;start+=20){
      ArrayList<JSONObject> batch=new ArrayList<>();StringJoiner lat=new StringJoiner(","),lon=new StringJoiner(",");
      for(int i=start;i<Math.min(start+20,places.length());i++){
        JSONObject p=places.optJSONObject(i);if(p==null)continue;
        double a=p.optDouble("lat"),b=p.optDouble("lon");
        if(!Double.isFinite(a)||!Double.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180)continue;
        long until=p.optLong("until",0);if(until>0&&now>until)continue; // 4.7 : « là où je dors » périmé (36 h)
        batch.add(p);lat.add(String.format(Locale.US,"%.4f",a));lon.add(String.format(Locale.US,"%.4f",b));
      }
      if(batch.isEmpty())continue;
      try{
        Object raw=fetch("https://api.open-meteo.com/v1/forecast?latitude="+lat+"&longitude="+lon+"&hourly=temperature_2m,wind_gusts_10m,precipitation_probability,weather_code&forecast_days=2&timezone=GMT&timeformat=unixtime");
        JSONArray arr=raw instanceof JSONArray?(JSONArray)raw:new JSONArray().put(raw);
        checked=true;
        for(int j=0;j<batch.size();j++){
          JSONObject data=arr.optJSONObject(j);if(data==null)continue;
          JSONObject h=data.optJSONObject("hourly");if(h==null)continue;JSONArray time=h.optJSONArray("time");if(time==null)continue;
          Map<String,Hit> hits=new LinkedHashMap<>();
          for(int i=0;i<time.length();i++){long t=time.optLong(i,0);if(t+3600<=now||t>now+86400)continue;
            double temp=at(h,"temperature_2m",i),gust=at(h,"wind_gusts_10m",i),rain=at(h,"precipitation_probability",i);
            if(gust>=windMax)hit(hits,"wind",t,gust,false);
            if(rain>=rainMax)hit(hits,"rain",t,rain,false);
            if(temp<=coldMax)hit(hits,"cold",t,temp,true);
            if(temp>=heatMax)hit(hits,"heat",t,temp,false);
            if(at(h,"weather_code",i)>=95)hit(hits,"storm",t,0,false);
          }
          JSONObject place=batch.get(j);
          // 4.7 (#99) : « déjà notifié » par lieu ET par type : « rafales » puis « rafales, pluie » ne renvoie que la pluie.
          StringJoiner fresh=new StringJoiner(", ");
          for(Hit x:hits.values()){
            String key="seen:"+place.optString("lat")+","+place.optString("lon")+":"+x.type;
            if(now-prefs(this).getLong(key,0)<12*3600)continue;
            fresh.add(text(this,x,now));if(urgent(x,now))loud=true;
            if(seen==null)seen=prefs(this).edit();seen.putLong(key,now);
          }
          if(fresh.length()>0){hitPlaces.add(place);lines.add(fresh.toString());}
        }
      }catch(Exception ignored){}
    }
    SharedPreferences.Editor e=seen!=null?seen:prefs(this).edit();
    if(checked)e.putLong("lastCheck",now);
    if(!lines.isEmpty()){e.putLong("lastSent",now);e.putString("lastText",line(hitPlaces.get(0),lines.get(0))+(lines.size()>1?" (+"+(lines.size()-1)+")":""));}
    e.apply();
    if(cancelled||lines.isEmpty()||!new JSONObject(prefs(this).getString("config","{}")).optBoolean("enabled"))return;
    channels(this,nm);
    String channel=loud?CHANNEL:CHANNEL_QUIET;
    // 4.7 (#99) : une notification par lieu (toucher ouvre ce spot), regroupées sous un résumé.
    int shown=Math.min(lines.size(),6);
    Notification.InboxStyle style=new Notification.InboxStyle().setBigContentTitle(Texts.get(this,"alerts.next24","Prévisions · prochaines 24 h"));
    for(int i=0;i<shown;i++){
      JSONObject place=hitPlaces.get(i);String name=name(place);
      int id=2000+Math.floorMod((place.optString("lat")+","+place.optString("lon")).hashCode(),100000);
      nm.notify(id,new Notification.Builder(this,channel).setSmallIcon(icon(this)).setContentTitle(name)
        .setContentText(lines.get(i)).setStyle(new Notification.BigTextStyle().bigText(lines.get(i)))
        .setGroup(GROUP).setContentIntent(open(this,id,place)).setAutoCancel(true).setWhen(now*1000).setShowWhen(true).build());
      style.addLine(line(place,lines.get(i)));
    }
    if(lines.size()>shown)style.setSummaryText(Texts.plural(this,"alerts.more",lines.size()-shown,"+{n} lieu","+{n} lieux"));
    nm.notify(ID,new Notification.Builder(this,channel).setSmallIcon(icon(this)).setContentTitle(Texts.get(this,"alerts.title","Météo Charly · seuils dépassés"))
      .setContentText(line(hitPlaces.get(0),lines.get(0))).setStyle(style).setGroup(GROUP).setGroupSummary(true)
      .setContentIntent(open(this,ID,lines.size()==1?hitPlaces.get(0):null)).setAutoCancel(true).build());
  }
}
