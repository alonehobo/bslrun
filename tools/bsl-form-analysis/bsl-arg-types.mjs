// The kinds of values the parameters of the platform's methods and functions refuse, as 1C 8.5.4 answered each
// when asked with a value of every kind: «Несоответствие типов (параметр номер 'N')». A letter is a kind
// (argKind below), * all of them (an object of the platform is asked for); the parameters are divided by «|».
const ARG_REFUSED = {
  'массив': `установить set:#n
вставить insert:#n
получить get:#n
удалить delete:#n`,
  'фиксированныймассив': `получить get:#n`,
  'списокзначений': `получить get:#n
вставить insert:#n|||#b|abdeghklmnoqrstvxyz
добавить add:||#b|abdeghklmnoqrstvxyz
загрузитьзначения loadvalues:bdeghklmnoqrstuvxyz
сдвинуть move:#n|#n
заполнитьпометки fillchecks:#b
индекс indexof:#k
найтипоидентификатору findbyid:#n
сортироватьпозначению sortbyvalue:abdeghklmnoqrstvxyz
сортироватьпопредставлению sortbypresentation:abdeghklmnoqrstvxyz
удалить delete:#n`,
  'таблицазначений': `индекс indexof:#k
выгрузитьколонку unloadcolumn:#s
вставить insert:#n
загрузитьколонку loadcolumn:bdeghklmnoqrstuvxyz|#s
итог total:#s
найтистроки findrows:abdeghklmnoqstuvxyz
получить get:#n
сдвинуть move:#n|#n
скопировать copy:bdeghklmnoqstvxyz
сортировать sort:|abdeghklmnoqrstvxyz`,
  'коллекцияколоноктаблицызначений': `вставить insert:#n||abdeghklmnqrstvxyz||adeghklmorstvxyz
добавить add:|abdeghklmnqrstvxyz||adeghklmorstvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#s|#n
удалить delete:#s`,
  'строкатаблицызначений': `получить get:#n
установить set:#n`,
  'индексыколлекции': `удалить delete:#n`,
  'коллекциястрокдеревазначений': `загрузитьколонку loadcolumn:bdeghklmnoqrstuvxyz|#s
вставить insert:#n
выгрузитьколонку unloadcolumn:#s
индекс indexof:#k
итог total:#s|#b
найти find:||#b
найтистроки findrows:abdeghklmnoqstuvxyz
получить get:#n
сдвинуть move:#n`,
  'строкадеревазначений': `получить get:#n
установить set:#n`,
  'коллекцияколонокдеревазначений': `вставить insert:#n||abdeghklmnqrstvxyz||adeghklmorstvxyz
добавить add:|abdeghklmnqrstvxyz||adeghklmorstvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#s|#n
удалить delete:#s`,
  'описаниетипов': `содержиттип containstype:abdeghklmnoqrsuvxyz`,
  'текстовыйдокумент': `вставитьстроку insertline:#n
вывести put:#k
заменитьстроку replaceline:#n
прочитать read:|abdghklmnortvxyz
получитьстроку getline:#n
удалитьстроку deleteline:#n
установитьтипфайла setfiletype:abdghklmnortvxyz`,
  'чтениеxml': `uriпространстваименатрибута attributenamespaceuri:abdeghklmoqrstuvxyz
значениеатрибута attributevalue:#s|abdghklmnortvxyz
имяатрибута attributename:abdeghklmoqrstuvxyz
локальноеимяатрибута attributelocalname:abdeghklmoqrstuvxyz
получитьатрибут getattribute:#s|abdghklmnortvxyz
префиксатрибута attributeprefix:abdeghklmoqrstuvxyz
типатрибута attributetype:abdeghklmoqrstuvxyz
перейтиксодержимому movetocontent:#k
установитьстроку setstring:abdghklmnortuvxyz|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz
открытьфайл openfile:abdghlmnortuvxyz
открытьпоток openstream:*`,
  'записьxml': `записатьбезобработки writeraw:abdghklmnortuvxyz
записатьатрибут writeattribute:abdghklmnortuvxyz|abdghklmnortuvxyz|abdghklmnortvxyz
записатькомментарий writecomment:abdghklmnortuvxyz
записатьинструкциюобработки writeprocessinginstruction:abdghklmnortuvxyz|abdghklmnortuvxyz
записатьсоответствиепространстваимен writenamespacemapping:abdghklmnortuvxyz|abdghklmnortuvxyz
записатьначалоатрибута writestartattribute:abdghklmnortuvxyz|abdghklmnortvxyz
записатьначалоэлемента writestartelement:abdghklmnortuvxyz|abdghklmnortvxyz
записатьтекущий writecurrent:#k
записатьсекциюcdata writecdatasection:abdghklmnortuvxyz
записатьссылкунасущность writeentityreference:abdghklmnortuvxyz
записатьтекст writetext:abdghklmnortuvxyz
найтипрефикс lookupprefix:abdghklmnortuvxyz
записатьтипдокумента writedocumenttype:||abdghklmnortvxyz|abdghklmnortvxyz
установитьстроку setstring:abdghklmnortvxyz
открытьфайл openfile:abdghlmnortuvxyz
открытьпоток openstream:*`,
  'чтениеjson': `установитьстроку setstring:abdghklmnortuvxyz
открытьфайл openfile:abdghlmnortuvxyz
открытьпоток openstream:*`,
  'записьjson': `записатьбезобработки writeraw:abdghklmnortuvxyz
записатьимясвойства writepropertyname:abdghklmnortuvxyz
записатьзначение writevalue:adghklmortvxyz
установитьстроку setstring:abdeghklmnoqrstvxyz
открытьфайл openfile:abdghlmnortuvxyz
открытьпоток openstream:*`,
  'табличныйдокумент': `вывести put:#k
вставитьобласть insertarea:#k
область area:|adeghklmorstvxyz|adeghklmorstvxyz|adeghklmorstvxyz|abdeghklmnoqrstvxyz
получитькомпактныйдокумент getcompactdocument:adeghklmorstvxyz|abdeghklmnoqrstvxyz
присоединить join:#k
найтизначение findvalue:|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz|#b|#b
найтитекст findtext:|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz|#b|#b|#b|#b
получитьобласть getarea:|adeghklmorstvxyz|adeghklmorstvxyz|adeghklmorstvxyz|abdeghklmnoqrstvxyz
преобразоватьвкомпактныйдокумент converttocompactmode:adeghklmorstvxyz|abdeghklmnoqrstvxyz
проверитьприсоединение checkattachment:#k
прочитать read:|abdeghklmnoqrstvxyz
удалитьобласть deletearea:#k
установитьрастягиваниепогоризонтали sethorizontalstretch:#b`,
  'областьячеектабличногодокумента': `обвести outline:abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz
очистить clear:#b|#b|#b
сгруппировать group:|abdeghklmnoqrstvxyz
установитьэлементуправления setcontrol:abdeghklmnoqrsuvxyz
содержитобласть containsarea:#k`,
  'результатзапроса': `выгрузить unload:#k
выбрать select:#k`,
  'выборкаизрезультатазапроса': `выбрать select:#k
получить get:#n`,
  'моментвремени': `сравнить compare:#k`,
  'потоквпамяти': `записать write:#k
копироватьв copyto:#k
прочитать read:#k
установитьразмер setsize:abdeghklmoqrstuvxyz`,
  'чтениеданных': `копироватьв copyto:#k
разделить split:bdghklmnortuvxyz
прочитатьдо readto:bdghklmnortuvxyz|abdghklmnortvxyz
пропустить skip:abdeghklmoqrstuvxyz
пропуститьдо skipto:bdghklmnortuvxyz|abdghklmnortvxyz
прочитать read:abdeghklmoqrstvxyz
прочитатьстроку readline:abdghklmnortvxyz|abdghklmnortvxyz
прочитатьвбуфердвоичныхданных readintobinarydatabuffer:abdeghklmoqrstvxyz
прочитатьсимволы readchars:abdeghklmoqrstvxyz|abdghklmnortvxyz
прочитатьцелое16 readint16:abdeghklmnoqrstvxyz
прочитатьцелое32 readint32:abdeghklmnoqrstvxyz
прочитатьцелое64 readint64:abdeghklmnoqrstvxyz
разделитьначастипо splitinpartsof:abdeghklmoqrstuvxyz`,
  'записьданных': `записать write:abdeghklmnoqrstuvxz
записатьстроку writeline:abdghklmnortuvxyz|abdghklmnortvxyz|abdghklmnortvxyz
записатьбайт writebyte:abdeghklmoqrstuvxyz
записатьбуфердвоичныхданных writebinarydatabuffer:#k
записатьсимволы writechars:abdghklmnortuvxyz|abdghklmnortvxyz
записатьцелое16 writeint16:abdeghklmoqrstuvxyz|abdeghklmnoqrstvxyz
записатьцелое32 writeint32:abdeghklmoqrstuvxyz|abdeghklmnoqrstvxyz
записатьцелое64 writeint64:abdeghklmoqrstuvxyz|abdeghklmnoqrstvxyz`,
  'буфердвоичныхданных': `записать write:abdeghklmoqrstuvxyz|#k
записатьпобитовоеи writebitwiseand:abdeghklmoqrstuvxyz|#k
записатьпобитовоеили writebitwiseor:abdeghklmoqrstuvxyz|#k
записатьпобитовоеине writebitwiseandnot:abdeghklmoqrstuvxyz|#k
получитьсрез getslice:abdeghklmoqrstuvxyz|abdeghklmoqrstvxyz
записатьпобитовоеисключительноеили writebitwisexor:abdeghklmoqrstuvxyz|#k
инвертировать invert:abdeghklmoqrstvxyz|abdeghklmoqrstvxyz
получить get:abdeghklmoqrstuvxyz
прочитать read:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
разделить split:#k
соединить concat:#k
установить set:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
записатьцелое16 writeint16:#n|#n|*
прочитатьцелое16 readint16:#n|*
записатьцелое32 writeint32:#n|#n|*
прочитатьцелое32 readint32:#n|*
записатьцелое64 writeint64:#n|#n|*
прочитатьцелое64 readint64:#n|*`,
  'документdom': `вставитьперед insertbefore:#k
пространствоименпоумолчанию isdefaultnamespace:abdghklmnortuvxyz
добавитьдочерний appendchild:#k
создатьинструкциюобработки createprocessinginstruction:abdghklmnortuvxyz|abdghklmnortuvxyz
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz
создатькомментарий createcomment:abdghklmnortuvxyz
заменитьдочерний replacechild:#k
клонироватьузел clonenode:adeghklmnoqrstuvxyz
вычислитьвыражениеxpath evaluatexpathexpression:abdghklmnortuvxyz|#k
найтипрефикс lookupprefix:abdghklmnortuvxyz
создатьобходдерева createtreewalker:#k
создатьитераторузлов createnodeiterator:#k
удалитьдочерний removechild:#k
получитьпользовательскиеданные getuserdata:abdghklmnortuvxyz
сравнитьпозициювдокументе comparedocumentposition:#k
создатьсекциюcdata createcdatasection:abdghklmnortuvxyz
узелидентичен issamenode:#k
получитьэлементыпоимени getelementbytagname:|abdghklmnortvxyz
узелравен isequalnode:#k
установитьпользовательскиеданные setuserdata:abdghklmnortuvxyz
импортироватьузел importnode:#k
переименоватьузел renamenode:#k
создатьссылкунасущность createentityreference:abdghklmnortuvxyz
получитьэлементпоидентификатору getelementbyid:abdghklmnortuvxyz
создатьатрибут createattribute:abdghklmnortuvxyz|abdghklmnortvxyz
создатьвыражениеxpath createxpathexpression:abdghklmnortuvxyz|#k
создатьтекстовыйузел createtextnode:abdghklmnortuvxyz
создатьэлемент createelement:abdghklmnortuvxyz|abdghklmnortvxyz`,
  'элементdom': `пространствоименпоумолчанию isdefaultnamespace:abdghklmnortuvxyz
вставитьперед insertbefore:#k
установитьатрибутидентификатор setidattribute:abdghklmnortuvxyz|adghklmnortuvxyz|abdeghklmnoqrstvxyz
добавитьдочерний appendchild:#k
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz
установитьсоответствиепространстваимен setnamespacemapping:|abdghklmnortuvxyz|adeghklmnoqrstuvxyz
получитьузелатрибута getattributenode:abdghklmnortuvxyz|abdghklmnortvxyz
заменитьдочерний replacechild:#k
клонироватьузел clonenode:adeghklmnoqrstuvxyz
найтипрефикс lookupprefix:abdghklmnortuvxyz
удалитьдочерний removechild:#k
получитьпользовательскиеданные getuserdata:abdghklmnortuvxyz
сравнитьпозициювдокументе comparedocumentposition:#k
удалитьузелатрибута removeattributenode:#k
узелидентичен issamenode:#k
узелравен isequalnode:#k
установитьпользовательскиеданные setuserdata:abdghklmnortuvxyz
естьатрибут hasattribute:abdghklmnortuvxyz|abdghklmnortvxyz
отменитьсоответствиепространстваимен unsetnamespacemapping:abdghklmnortuvxyz
получитьатрибут getattribute:abdghklmnortuvxyz|abdghklmnortvxyz
получитьэлементыпоимени getelementbytagname:abdghklmnortuvxyz|abdghklmnortvxyz
удалитьатрибут removeattribute:abdghklmnortuvxyz|abdghklmnortvxyz
установитьузелатрибутаидентификатора setidattributenode:#k
установитьатрибут setattribute:abdghklmnortuvxyz|abdghklmnortuvxyz|abdghklmnortvxyz
установитьузелатрибута setattributenode:#k`,
  'списокузловdom': `элемент item:abdeghklmoqrstuvxyz`,
  'хешированиеданных': `добавить append:abdghklmnortuvxz`,
  'httpзапрос': `добавитьтокендоступа addaccesstoken:#k
установитьтелоиздвоичныхданных setbodyfrombinarydata:abdeghklmnoqrstuvxz`,
  'схемазапроса': `установитьтекстзапроса setquerytext:abdghklmnortuvxyz`,
  'настройкикомпоновкиданных': `наличиеотборауэлемента hasitemfilter:#k
очиститьотборэлемента clearitemfilter:#k
наличиепорядкауэлемента hasitemorder:#k
наличиевыборауэлемента hasitemselection:#k
получитьобъектпоидентификатору getobjectbyid:#k
наличиепараметроввыводауэлемента hasitemoutputparameters:#k
наличиеусловногооформленияуэлемента hasitemconditionalappearance:#k
настройкиэлемента itemsettings:#k
очиститьвыборэлемента clearitemselection:#k
очиститьпараметрывыводаэлемента clearitemoutputparameters:#k
очиститьпорядокэлемента clearitemorder:#k
очиститьусловноеоформлениеэлемента clearitemconditionalappearance:#k
получитьидентификаторпообъекту getidbyobject:#k`,
  'отборкомпоновкиданных': `получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'коллекцияэлементовотборакомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#k
удалить delete:#n`,
  'коллекциявыбранныхполейкомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#k
удалить delete:#n`,
  'объектметаданныхконфигурация': `найтипотипу findbytype:abdeghklmnoqrsuvxyz`,
  'коллекцияобъектовметаданных': `индекс indexof:#k
получить get:#n
содержит contains:#k`,
  'информацияобошибке': `являетсяошибкойкатегории iserrorofcategory:#k`,
  '*': `получитьсоответствиеобъектаиреквизитаформы getobjectandformattributeconformity:#k
получитьсоответствиеобъектаиформы getobjectandformconformity:#k
параметрыдоступа accessparameters:|#k
праводоступа accessright:|#k
представлениеправа rightpresentation:abdghklmnortuvxyz
представлениеприложения applicationpresentation:abdghklmnortuvxyz
рольдоступна isinrole:abdghklmnortuvxyz
представлениесобытияжурналарегистрации eventlogeventpresentation:abdghklmnortuvxyz
получитьзначенияотборажурналарегистрации geteventlogfiltervalues:abdghklmnortvxyz|abdghklmnortvxyz
получитьиспользованиесобытияжурналарегистрации geteventlogeventuse:abdghklmnortuvxyz
сократитьжурналрегистрации truncateeventlog:abeghklmnoqrstuvxyz|abdghklmnortuvxyz
xmlзначение xmlvalue:abdeghklmnoqrsuvxyz|abdghklmnortuvxyz
xmlтип xmltype:abdeghklmnoqrsuvxyz
возможностьчтенияxml canreadxml:#k
записатьxml writexml:#k
найтинедопустимыесимволыxml finddisallowedxmlcharacters:abdghklmnortuvxyz|abdeghklmoqrstuvxyz
изxmlтипа fromxmltype:abdghklmnortuvxyz|abdghklmnortuvxyz
импортмоделиxdto importxdtomodel:#k
получитьxmlтип getxmltype:#k
прочитатьxml readxml:#k
числопрописью numberinwords:#n
представлениепериода periodpresentation:abeghklmnoqrstuvxyz|abeghklmnoqrstuvxyz
строкасчислом stringwithnumber:|#n|#k
получитьbase64строкуизбуферадвоичныхданных getbase64stringfrombinarydatabuffer:#k
побитовоеили bitwiseor:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
проверитьбит checkbit:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
побитовоеисключительноеили bitwisexor:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
побитовоеи bitwiseand:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
получитьбуфердвоичныхданныхиздвоичныхданных getbinarydatabufferfrombinarydata:abdeghklmnoqrstuvxz
побитовоеине bitwiseandnot:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
побитовоене bitwisenot:abdeghklmoqrstuvxyz
побитовыйсдвигвлево bitwiseshiftleft:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
побитовыйсдвигвправо bitwiseshiftright:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
получитьbase64буфердвоичныхданныхизбуферадвоичныхданных getbase64binarydatabufferfrombinarydatabuffer:#k
получитьбуфердвоичныхданныхизстроки getbinarydatabufferfromstring:abdghklmnortuvxyz|abdghklmnortvxyz|adeghklmnoqrstvxyz
получитьстрокуиздвоичныхданных getstringfrombinarydata:abdeghklmnoqrstuvxz|abdghklmnortvxyz
получитьbase64двоичныеданныеиздвоичныхданных getbase64binarydatafrombinarydata:abdeghklmnoqrstuvxz
получитьhexбуфердвоичныхданныхизбуферадвоичныхданных gethexbinarydatabufferfrombinarydatabuffer:#k
получитьbase64строкуиздвоичныхданных getbase64stringfrombinarydata:abdeghklmnoqrstuvxz
получитьбуфердвоичныхданныхизbase64буферадвоичныхданных getbinarydatabufferfrombase64binarydatabuffer:#k
получитьhexдвоичныеданныеиздвоичныхданных gethexbinarydatafrombinarydata:abdeghklmnoqrstuvxz
получитьбуфердвоичныхданныхизbase64строки getbinarydatabufferfrombase64string:abdghklmnortuvxyz
получитьhexстрокуизбуферадвоичныхданных gethexstringfrombinarydatabuffer:#k
получитьбуфердвоичныхданныхизhexстроки getbinarydatabufferfromhexstring:abdghklmnortuvxyz
получитьhexстрокуиздвоичныхданных gethexstringfrombinarydata:abdeghklmnoqrstuvxz
получитьдвоичныеданныеизhexстроки getbinarydatafromhexstring:abdghklmnortuvxyz
получитьбуфердвоичныхданныхизhexбуферадвоичныхданных getbinarydatabufferfromhexbinarydatabuffer:#k
получитьдвоичныеданныеизстроки getbinarydatafromstring:abdghklmnortuvxyz|abdghklmnortvxyz|adeghklmnoqrstvxyz
получитьдвоичныеданныеизbase64двоичныхданных getbinarydatafrombase64binarydata:abdeghklmnoqrstuvxz
получитьдвоичныеданныеизbase64строки getbinarydatafrombase64string:abdghklmnortuvxyz
получитьдвоичныеданныеизhexдвоичныхданных getbinarydatafromhexbinarydata:abdeghklmnoqrstuvxz
получитьдвоичныеданныеизбуферадвоичныхданных getbinarydatafrombinarydatabuffer:#k
получитьстрокуизбуферадвоичныхданных getstringfrombinarydatabuffer:#k
проверитьпобитовоймаске checkbybitmask:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
разделитьдвоичныеданные splitbinarydata:abdeghklmnoqrstuvxz|abdeghklmoqrstuvxyz
краткоепредставлениеошибки brieferrordescription:#k
подробноепредставлениеошибки detailerrordescription:#k
записатьjson writejson:#k
записатьдатуjson writejsondate:abeghklmnoqrstuvxyz|#k
прочитатьjson readjson:#k
прочитатьдатуjson readjsondate:abdghklmnortuvxyz|#k
прочитатьзначениеjson readjsonvalue:abdghklmnortuvxyz
получитьданныевыбора getchoicedata:|abdeghklmnoqstuvxyz
получитьразмерданныхбазыданных getdatabasedatasize:bdeghklmnoqrstvxyz|bdeghklmnoqrstvxyz|bdeghklmnoqrstvxyz
получитьструктурухранениябазыданных getdbstoragestructureinfo:bdeghklmnoqrstvxyz|adeghklmnoqrstuvxyz
разорватьсоединениесвнешнимисточникомданных disconnectexternaldatasource:abdghklmnortvxyz
получитьимявременногофайла gettempfilename:abdghklmnortvxyz
получитьфункциональнуюопцию getfunctionaloption:|abdeghklmnoqstvxyz
значениеизстрокивнутр valuefromstringinternal:abdghklmnortuvxyz
значениеизфайла valuefromfile:abdghklmnortuvxyz
base64строка base64string:aghklmorvx
документзащищенпаролем documentispasswordprotected:abdghklmnortuvxyz
заполнитьзначениясвойств fillpropertyvalues:||abdghklmnortvxyz|abdghklmnortvxyz
смещениелетнеговремени daylighttimeoffset:|abeghklmnoqrstvxyz
местноевремя tolocaltime:abeghklmnoqrstuvxyz
поддерживаетсяфункциональностьмобильногоприложения mobileapplicationfunctionalitysupported:#k
получитьвнешнююнавигационнуюссылку getexternalurl:||abdeghklnoqrstvxyz
получитьнавигационнуюссылку geturl:|abdghklmnortvxyz|adeghklmostvxyz
получитьпредставлениянавигационныхссылок geturlspresentations:bdeghklmnoqrstuvxyz
смещениестандартноговремени standardtimeoffset:|abeghklmnoqrstvxyz
универсальноевремя touniversaltime:abeghklmnoqrstuvxyz
предопределенноезначение predefinedvalue:abdghklmnortuvxyz
числоиздвоичнойстроки numberfrombinarystring:abdghklmnortuvxyz
числоизшестнадцатеричнойстроки numberfromhexstring:abdghklmnortuvxyz
стрнайти strfind:||#k
получитьсклонениястрокипочислу getstringdeclensionsbynumber:|#n
стрзаменитьпорегулярномувыражению strreplacebyregularexpression:abdghklmnortuvxyz|abdghklmnortuvxyz|abdghklmnortuvxyz|adeghklmnoqrstuvxyz|adeghklmnoqrstuvxyz
стрнайтиивыделитьоформлением strfindandhighlightbyappearance:abdghklmnortuvxyz|bdghklmnortuvxyz
стрнайтивсепорегулярномувыражению strfindallbyregularexpression:abdghklmnortuvxyz|abdghklmnortuvxyz|adeghklmnoqrstuvxyz|adeghklmnoqrstuvxyz
стрнайтипорегулярномувыражению strfindbyregularexpression:abdghklmnortuvxyz|abdghklmnortuvxyz|#k
стрподобнапорегулярномувыражению strlikebyregularexpression:abdghklmnortuvxyz|abdghklmnortuvxyz|adeghklmnoqrstuvxyz|adeghklmnoqrstuvxyz
стрсоединить strconcat:bdeghklmnoqrstuvxyz
вычислитьсохраняемоезначениепароляпользователя evaluatestoreduserpasswordvalue:|abdeghklmnoqrstvxyz
получитьразмерданныхбазыданныхихранилищадвоичныхданных getdatabaseandbinarydatastoragedatasize:bdeghklmnoqrstvxyz|bdeghklmnoqrstvxyz|bdeghklmnoqrstvxyz
проверитьраскрытиепароля checkpasswordcompromise:abdghklmnortuvxyz
проверитьсоответствиепароляпользователясохраняемомузначению checkuserpasswordcompliancewithstoredvalue:abdghklmnortuvxyz|abdghklmnortuvxyz
сформироватьответдляаутентификацииоткрытымключом generateresponseforpublickeyauthentication:abdghklmnortuvxyz|abdghklmnortuvxyz`,
  'атрибутdom': `пространствоименпоумолчанию isdefaultnamespace:abdghklmnortuvxyz
вставитьперед insertbefore:#k
добавитьдочерний appendchild:#k
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz
заменитьдочерний replacechild:#k
найтипрефикс lookupprefix:abdghklmnortuvxyz
удалитьдочерний removechild:#k
сравнитьпозициювдокументе comparedocumentposition:#k
узелидентичен issamenode:#k
узелравен isequalnode:#k`,
  'библиотекамакетовоформлениякомпоновкиданных': `получить get:#n`,
  'библиотекастилей': `индекс indexof:#k
получить get:#n`,
  'вариантынастроеккомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'вложенныесхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'внешниеобработкименеджер': `создать create:|adghklmnortuvxyz|#k`,
  'внешниеотчетыменеджер': `создать create:|adghklmnortuvxyz|#k`,
  'временныетаблицызапроса': `индекс indexof:#k`,
  'выбранныеполякомпоновкиданных': `получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'выделенныеобластитабличногодокумента': `вставить insert:|#n
индекс indexof:#k
добавить add:#k
получить get:#n
сдвинуть move:|#n`,
  'выраженияиндексасхемызапроса': `найти find:abdghklmnortuvxyz
добавить add:abdghklmnortuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'выраженияитоговсхемызапроса': `добавить add:abdghklmnortuvxyz|abdghklmnortvxyz
индекс indexof:#k
найтиповыражению findbyexpression:abdghklmnortuvxyz
найтипополю findbyfield:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz`,
  'выраженияотборакомпоновкиданныхсхемызапроса': `найти find:abdghklmnortuvxyz
добавить add:abdghklmnortuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz`,
  'выраженияпорядкасхемызапроса': `индекс indexof:#k
добавить add:abdghklmnortuvxyz
найти find:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'выражениясхемызапроса': `добавить add:abdghklmnortuvxyz
индекс indexof:#k
найти find:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz
установить set:abdeghklmoqrstuvxyz|#k`,
  'выраженияупорядочиваниякомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'вычисляемоеполесхемыкомпоновкиданных': `установитьдоступныезначения setavailablevalues:abdeghkmnoqrstvxyz`,
  'вычисляемыеполясхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'генераторслучайныхчисел': `случайноечисло randomnumber:adeghklmorstvxyz|adeghklmorstvxyz`,
  'диаграмма': `заполнитьцветасерий fillseriescolors:abdeghklmnoqrstvxyz
получитьзначение getvalue:#n
установитьзначение setvalue:#n`,
  'диаграммаганта': `найтизначениепоидентификатору findvaluebyid:#k
найтиинтервалпоидентификатору findintervalbyid:#k
развернутасерия seriesexpanded:#k
получитьзначение getvalue:#k
развернутаточка pointexpanded:#k
развернутьсерию expandseries:#k
развернутьточку expandpoint:#k`,
  'документpdf': `добавитьотображаемыйобъект addrepresentationobject:#k
добавитьподпись addsignature:#k
получитьописанияподписей getsignaturedescriptions:#k
проверитьподписи verifysignatures:#k
проверитьподпись verifysignature:abdghklmnortuvxyz|#k`,
  'доступныепараметрыкомпоновкиданных': `найтипараметр findparameter:#k`,
  'доступныеполякомпоновкиданных': `найтиполе findfield:#k
получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'запросвыборасхемызапроса': `установитьтекстзапроса setquerytext:abdghklmnortuvxyz`,
  'значенияпараметроввыводакомпоновкиданных': `найтизначениепараметра findparametervalue:#k
получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k
установитьзначениепараметра setparametervalue:abdghklmnortuvxyz`,
  'значенияпараметровданныхкомпоновкиданных': `получитьобъектпоидентификатору getobjectbyid:#k
найтизначениепараметра findparametervalue:#k
получитьидентификаторпообъекту getidbyobject:#k
установитьзначениепараметра setparametervalue:abdghklmnortuvxyz`,
  'значенияпараметровмакетакомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'индексысхемызапроса': `индекс indexof:#k
получить get:abdeghklmoqrstuvxyz`,
  'используемыекопиибазыданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#n`,
  'источникиданныхмакетакомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'источникисхемызапроса': `индекс indexof:#k
найтипоимени findbyname:abdghklmnortuvxyz
добавить add:abdghklmnoruvxyz|abdghklmnortuvxyz|abdghklmnortuvxyz
заменить replace:abdeghklmoqrstuvxyz
найтипопсевдониму findbyalias:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz`,
  'картинка': `получитьдвоичныеданные getbinarydata:#b|abdeghklnoqrstvxyz`,
  'коллекцияатрибутовdom': `получитьименованныйэлемент getnameditem:abdghklmnortuvxyz|abdghklmnortvxyz
установитьименованныйэлемент setnameditem:#k
элемент item:abdeghklmoqrstuvxyz`,
  'коллекциявложенийpdf': `добавить add:euxz|abdeghklmnoqrstuvxz|abdghklmnortuvxyz|#k
индекс indexof:#k
найти find:euxz
получить get:#n`,
  'коллекциявстроенныхтаблиц': `индекс indexof:#k
добавить add:#k
получить get:#n`,
  'коллекциядействийэлементарезультатаглобальногопоиска': `добавить add:||abdeghklmnoqrstvxyz
индекс indexof:#k`,
  'коллекциядоступныхобъектовнастройкикомпоновкиданных': `получить get:#n
индекс indexof:#k`,
  'коллекциядоступныхпараметровкомпоновкиданных': `получить get:#n
индекс indexof:#k`,
  'коллекциядоступныхполейкомпоновкиданных': `индекс indexof:#k
получить get:#n`,
  'коллекциязначенийпараметровкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n`,
  'коллекциязначенийсвойстваобъектаметаданных': `содержит contains:#k`,
  'коллекцияидентификаторовприложенийсистемывзаимодействия': `добавить add:#k
содержит contains:#k`,
  'коллекцияизмеренийпланировщика': `индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'коллекцияиндексовxbase': `получить get:#n`,
  'коллекцияинтерваловфонапланировщика': `вставить insert:#k
индекс indexof:#k
добавить add:abeghklmnoqrstuvxyz|abeghklmnoqrstuvxyz
получить get:#n
сдвинуть move:#k`,
  'коллекцияколонокрезультатазапроса': `получить get:#n
индекс indexof:#k`,
  'коллекцияобластейтабличногодокумента': `получить get:#n`,
  'коллекцияоформляемыхполейкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'коллекцияпакетовxdto': `получить get:#s`,
  'коллекцияполейxbase': `получить get:#n`,
  'коллекциярисунковтабличногодокумента': `индекс indexof:#k
добавить add:#k
получить get:#n`,
  'коллекциясвойствxdto': `получить get:#s`,
  'коллекциятекущихпериодовотображенияпланировщика': `индекс indexof:#k
вставить insert:#k
добавить add:abeghklmnoqrstuvxyz|abeghklmnoqrstuvxyz
получить get:#n
сдвинуть move:#k`,
  'коллекцияэлементовпланировщика': `индекс indexof:#k
вставить insert:#k
получить get:#n
сдвинуть move:#k`,
  'коллекцияэлементовпорядкакомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
сдвинуть move:#k
получить get:#n`,
  'коллекцияэлементовструктурынастроеккомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'коллекцияэлементовусловногооформлениякомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'коллекцияэлементовформатированногодокумента': `индекс indexof:#k
вставить insert:#n
получить get:#n
сдвинуть move:#n`,
  'колонкисхемызапроса': `индекс indexof:#k
найти find:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'компоновщикмакетакомпоновкиданных': `выполнить execute:#k`,
  'компоновщикнастроеккомпоновкиданных': `восстановить refresh:#k
загрузитьнастройки loadsettings:#k
загрузитьфиксированныенастройки loadfixedsettings:#k`,
  'константыменеджер': `создатьнабор createset:bdghklmnortvxyz`,
  'контекстпространствименxml': `найтипрефикс lookupprefix:abdghklmnortuvxyz
префиксы prefixes:abdghklmnortuvxyz
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz`,
  'контрольныеточкиитоговсхемызапроса': `найтиповыражению findbyexpression:abdghklmnortuvxyz
добавить add:abdghklmnortuvxyz
найтипоимениколонки findbycolumnname:abdghklmnortuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'конфигурациядокументаdom': `возможноустановитьпараметр cansetparameter:abdghklmnortuvxyz
установитьпараметр setparameter:abdghklmnortuvxyz
получитьпараметр getparameter:abdghklmnortuvxyz`,
  'конфигурацияпостроителяdom': `возможноустановитьпараметр cansetparameter:abdghklmnortuvxyz
установитьпараметр setparameter:abdghklmnortuvxyz
получитьпараметр getparameter:abdghklmnortuvxyz`,
  'макетобластикомпоновкиданных': `индекс indexof:#k
добавить add:abdeghklmnoqrsuvxyz
получить get:#n
сдвинуть move:#k`,
  'макетыгруппировоксхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'макетыполейитогасхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'макетыполейсхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'менеджервнешниххранилищдвоичныхданных': `найти find:abdghklmnortuvxyz`,
  'менеджеристорииданных': `записатькомментарий writecomment:abdeghklmnoqrstuvyz
записатьверсию writeversion:#k
выбратьверсии selectversions:abdeghklmnoqstuvxyz
выполнитьобработкупослезаписиверсий executeafterwriteversionsprocessing:bdeghklmnoqrstvyz
обновитьисторию updatehistory:deghklmnoqrstvyz|deghklmnoqrstvxyz|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz
удалитьверсии deleteversions:abdeghklmnoqrstuvyz
получитьданныеверсии getversiondata:abdeghklmnoqrstuvyz
сформироватьповерсии generatefromversion:abdeghklmnoqrstuvyz
получитьметаданные getmetadata:abdeghklmnoqrstuvyz
получитьнастройки getsettings:#k
получитьразличияверсий getversiondiff:abdeghklmnoqrstuvyz
удалитьизобработкипослезаписиверсий deletefromafterwriteversionsprocessing:bdeghklmnoqrstvyz
установитьнастройки setsettings:#k`,
  'менеджеркопийбазыданных': `добавить add:|abdeghklmnoqrstvxyz
получитьдоступныеметаданные getavailablemetadata:abdghklmnortvxyz
получитьинформациюобиспользованиибазыданныхкопии getcopydatabaseuseinformation:abdghklmnortuvxyz
установитьверсиюстандартнойрепликации setstandardreplicationversion:#k`,
  'менеджеробработкиошибок': `подробноепредставлениеошибки detailerrordescription:#k
краткоепредставлениеошибки brieferrordescription:#k
установитьнастройкиобработкиошибокпризапуске seterroronstartupprocessingsettings:#k
установитьобщиенастройки setcommonsettings:#k`,
  'менеджеробработкистрокиxml': `найтинедопустимыесимволыxml finddisallowedxmlcharacters:abdghklmnortuvxyz|abdeghklmoqrstuvxyz|abdghklmnortuvxyz
удалитьнедопустимыесимволыxml deletedisallowedxmlcharacters:abdghklmnortuvxyz|abdghklmnortuvxyz`,
  'менеджеротслеживаниядоступностивнешнихресурсов': `добавить add:abdghklmnortuvxyz|abdeghklmoqrstuvxyz|adeghklmnoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'менеджерпроверкивстроенныхпокупок': `проверитьквитанциювстроеннойпокупки validateinapppurchasereceipt:#k`,
  'менеджерработысречью': `выполнитьотложенноераспознавание executedelayedspeechtotext:abdeghklmnoqrstuvxz|#k
установитьдополнительнуюграмматикуинформационнойбазы setinfobaseadditionalgrammar:|bdeghklmnoqrstuvxyz
отменитьотложенноераспознавание canceldelayedspeechtotext:#k
получитьмодельраспознаваниявовременноехранилище getspeechtotextmodeltotempstorage:#k
получитьрезультатыотложенныхраспознаваний getdelayedspeechtotextresults:bdeghklmnoqrstuvxyz
синтезировать synthesize:||abdeghklnoqrstvxyz|#k
получитьмодельсинтезавовременноехранилище gettexttospeechmodeltotempstorage:#k
удалитьмодельраспознаваниядляинформационнойбазы deleteinfobasespeechtotextmodel:#k
удалитьмодельсинтезадляинформационнойбазы deleteinfobasetexttospeechmodel:#k
установитьданныеработысречьюинформационнойбазы setinfobasespeechprocessingdata:abdeghklmnoqrstvxyz
установитьпараметрывнешнегоподключенияинформационнойбазы setinfobaseexternalconnectionparameters:abdeghklmnoqrstvxyz`,
  'менеджерсистемывзаимодействия': `выполнитьрегистрациюинформационнойбазы registerinfobase:#k
получитьинформациюовидеоконференциях getvideoconferenceinformation:#k
добавитьвадминистраторыабонента addtosubscriberadministrators:#k
исключитьизадминистраторовабонента excludefromsubscriberadministrators:#k
удалитьвыгрузкуданных deletedatadump:#k
отменитьсовместноеиспользованиеприложенийабонента cancelsubscriberapplicationlinks:#k
получитьшаблонысообщения getmessagetemplates:#k
получитьадресвыгрузкиданных getdatadumpaddress:#k
получитьбота getbot:#k
получитьвремяокончаниядоступностиответа getansweravailabilityendtime:#k
получитьвыгрузкуданных getdatadumps:#k
получитьинтеграцию getintegration:u
получитьнавигационнуюссылкувнешнегодоступа getexternalaccessurl:#k
получитьнавигационнуюссылкуприглашениявобсуждение getinviteurltoconversation:#k
установитьописаниевыгрузкиданных setdatadumpdescription:#k
получитьобсуждения getconversations:#k
получитьотображениеоповещенийобсуждения getconversationnotificationrepresentation:#k
получитьприложение getapplication:#k
получитьрежимнаблюдения getwatchmode:#k
получитьсообщение getmessage:#k
получитьсообщения getmessages:#k
получитьшаблонсообщения getmessagetemplate:#k
создатьсообщение createmessage:#k
удалитьсообщение deletemessage:#k
установитьотображениеоповещенийобсуждения setconversationnotificationrepresentation:#k
установитьпредставленияшаблонасообщения setmessagetemplatepresentations:#k
установитьсовместноеиспользованиеприложенийабонента setsubscriberapplicationlinks:#k
установитьрежимнаблюдения setwatchmode:#k`,
  'менеджерхранилищадвоичныхданных': `очиститьнеиспользуемоеместопоуниверсальнойдате clearunusedspacebyuniversaldate:abeghklmnoqrstuvxyz
установитьиспользованиекакхранилищапоумолчанию setusingasdefaultstorage:adeghklmnoqrstuvxyz
получитьуниверсальнуюдатусозданиярезервнойкопии getbackupcreationuniversaldate:abdghklmnortuvxyz
установитьрежимразмещениякопийданныхвхранилищедвоичныхданных setbinarydatastoragedatacopiesplacementmode:#k
создатьдифференциальнуюрезервнуюкопию createdifferentialbackup:abdghklmnortuvxyz|abdghklmnortuvxyz|abeghklmnoqrstuvxyz
создатьполнуюрезервнуюкопию createfullbackup:abdghklmnortuvxyz|abeghklmnoqrstuvxyz
установитьключипроверкитокеновдоступа setaccesstokensverificationkeys:#k
установитьрежимчтениязаписихранилищадвоичныхданных setbinarydatastoragereadwritemode:#k
установитьрежимиспользованияхранилищадвоичныхданных setbinarydatastorageusemode:#k
установитьсоставхранимыхданных setstoreddatacontent:#k`,
  'менеджершаблоновнастроеквторогофакторааутентификации': `найтипоимени findbyname:abdghklmnortuvxyz`,
  'наборсхемxml': `добавить add:#k
получить get:#s
проверить validate:abdeghklmnoqrstvxyz`,
  'наборыданныхмакетакомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'наборыданныхсхемыкомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
сдвинуть move:#k
получить get:#n`,
  'настройкапорядка': `индекс indexof:#k
получить get:#n`,
  'областьоформления': `установитьдоступныеполя setavailablefields:#k`,
  'обработкакартинок': `выделитьзначимуючасть selectkeyarea:#k`,
  'операторысхемызапроса': `добавить add:abdeghklmnoqrstvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'описаниямакетовсхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'описаниясистемлинейныхуравнений': `получить get:#n`,
  'отбор': `индекс indexof:#k
сдвинуть move:#n|#n
получить get:#n
установитьдоступныеполя setavailablefields:#k`,
  'оформляемыеполякомпоновкиданных': `получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'пакетxdto': `получить get:#s`,
  'пакетзапросовсхемызапроса': `добавить add:abdeghklmnoqrsuvxyz
добавитькопию addcopy:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz`,
  'параметрсхемыкомпоновкиданных': `установитьдоступныезначения setavailablevalues:abdeghkmnoqrstvxyz`,
  'параметрымакетатабличногодокумента': `получить get:#n
заполнить fill:bdegknqstuz
установить set:#n`,
  'параметрымакетатекстовогодокумента': `заполнить fill:bdegknqstuz
получить get:#n
установить set:#n`,
  'параметрысхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'планыобменаменеджер': `выбратьизменения selectchanges:#k
записатьизменения writechanges:#k
прочитатьизменения readchanges:#k
зарегистрироватьизменения recordchanges:#k
изменениезарегистрировано ischangerecorded:#k
прочитатьизмененияконфигурацииирасширенийконфигурации readconfigurationandconfigurationextensionschanges:#k
прочитатьописаниеизменений readchangesdescription:#k
создатьначальныйобраз createinitialimage:#k
удалитьрегистрациюизменений deletechangerecords:#k
установитьглавныйузел setmasternode:abdeghklmnoqrstvxyz`,
  'полосыизмерительнойдиаграммы': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'полявыборакомпоновкиданныхсхемызапроса': `найти find:abdghklmnortuvxyz
добавить add:abdghklmnortuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz
сдвинуть move:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz`,
  'поляитогасхемыкомпоновкиданных': `сдвинуть move:#k
вставить insert:#n
индекс indexof:#k
получить get:#n`,
  'полясхемызапроса': `добавить add:abdghklmnortuvxyz|abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
найти find:abdghklmnortuvxyz
индекс indexof:#k
получить get:abdeghklmoqrstuvxyz
установить set:abdeghklmoqrstuvxyz|#k`,
  'порядок': `индекс indexof:#k
получить get:#n
сдвинуть move:#n|#n
установитьдоступныеполя setavailablefields:#k`,
  'порядоккомпоновкиданных': `получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'построительdom': `прочитать read:#k
прочитатьвконтексте readwithcontext:#k`,
  'построительзапроса': `настроитьрасшифровку initdetails:#k`,
  'построительотчета': `вывести put:abdeghklmnoqrstvxyz
установитьнастройки setsettings:#k
получитьнастройки getsettings:#b|#b|#b|#b|#b
настроитьрасшифровку initdetails:#k`,
  'построительсхемxml': `создатькомпонентуxs createxscomponent:#k
создатьсхемуxml createxmlschema:#k`,
  'поток': `копироватьв copyto:#k
прочитать read:#k
установитьразмер setsize:abdeghklmoqrstuvxyz`,
  'преобразованиеxsl': `добавитьпараметр addparameter:abdghklmnortuvxyz||adghklmortvxyz
загрузитьтаблицустилейxslизстроки loadxslstylesheetfromstring:abdghklmnortuvxyz
загрузитьтаблицустилейxsl loadxslstylesheet:#k
загрузитьтаблицустилейxslизузла loadxslstylesheetfromnode:#k
преобразовать transform:#k
преобразоватьизстроки transformfromstring:abdghklmnortuvxyz|abdeghklmnoqrstvxyz
преобразоватьизузла transformfromnode:#k
удалитьпараметр removeparameter:abdghklmnortuvxyz|abdghklmnortvxyz`,
  'процессорвыводарезультатакомпоновкиданныхвколлекциюзначений': `вывести output:#k
установитьобъект setobject:abdeghklmnoqrstxyz
вывестиэлемент outputitem:#k`,
  'процессорвыводарезультатакомпоновкиданныхвтабличныйдокумент': `вывести output:#k
вывестиэлемент outputitem:#k
установитьдокумент setdocument:abdeghklmnoqrstvxyz`,
  'расчетсистемлинейныхуравнений': `получитьглубинуграфа getgraphdepth:#n
получитькомпонентысвязности getconnectedcomponents:#k
рассчитатьсистемылинейныхуравнений solvesystemsoflinearequations:#b|adeghklmoqrstvxyz`,
  'результатглобальногопоиска': `индекс indexof:#k
вставить insert:abdeghklmoqrstuvxyz||abdghklmnortvxyz|abdeghklmnoqrstvxyz|abdghklmnortvxyz|abdghklmnortvxyz
добавить add:|abdghklmnortvxyz|abdeghklmnoqrstvxyz|abdghklmnortvxyz|abdghklmnortvxyz
получить get:abdeghklmoqrstuvxyz`,
  'рисуноктабличногодокумента': `установитьвыделенныеэлементы setselecteditems:bdeghklmnoqrstuvxyz`,
  'связинаборовданныхмакетакомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'связинаборовданныхсхемыкомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'сериализаторxdto': `прочитатьxdto readxdto:#k
записатьxml writexml:#k
xmlзначение xmlvalue:abdeghklmnoqrsuvxyz|abdghklmnortuvxyz
xmlтип xmltype:abdeghklmnoqrsuvxyz
изxmlтипа fromxmltype:abdghklmnortuvxyz|abdghklmnortuvxyz
возможностьчтенияxml canreadxml:#k
записатьjson writejson:#k
получитьxmlтип getxmltype:#k
прочитатьjson readjson:#k
прочитатьxml readxml:#k`,
  'составкопиибазыданных': `сдвинуть move:#n
добавитьсостав addcontent:#k
вставить insert:#n
индекс indexof:#k
получить get:#n
найти find:#k`,
  'составхранимыхданныххранилищадвоичныхданных': `найти find:#k
добавить add:#k
получить get:#n`,
  'списокстрокdom': `элемент item:abdeghklmoqrstuvxyz
содержит contains:abdghklmnortuvxyz`,
  'средстваpdfдокументов': `документзащищенпаролем documentispasswordprotected:abdghklmnortuvxyz`,
  'схемаxml': `клонироватькомпоненту clonecomponent:adeghklmnoqrstuvxyz
содержит contains:#k
разрешитьобъявлениеатрибута resolveattributedeclaration:abdghklmnortuvxyz
разрешитьобъявлениеэлемента resolveelementdeclaration:abdghklmnortuvxyz
разрешитьопределениегруппыатрибутов resolveattributegroupdefinition:abdghklmnortuvxyz
разрешитьопределениегруппымоделей resolvemodelgroupdefinition:abdghklmnortuvxyz`,
  'таблицыдляизменениясхемызапроса': `добавить add:abdghklmnortuvxyz
индекс indexof:#k
найти find:abdghklmnortuvxyz
получить get:abdeghklmoqrstuvxyz`,
  'текстdom': `пространствоименпоумолчанию isdefaultnamespace:abdghklmnortuvxyz
вставитьперед insertbefore:#k
добавитьдочерний appendchild:#k
добавитьданные appenddata:abdghklmnortuvxyz
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz
заменитьдочерний replacechild:#k
клонироватьузел clonenode:adeghklmnoqrstuvxyz
найтипрефикс lookupprefix:abdghklmnortuvxyz
удалитьдочерний removechild:#k
сравнитьпозициювдокументе comparedocumentposition:#k
узелидентичен issamenode:#k
узелравен isequalnode:#k
вставитьданные insertdata:abdeghklmoqrstuvxyz|abdghklmnortuvxyz
выбратьданные substringdata:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
заменитьданные replacedata:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz|abdghklmnortuvxyz
удалитьданные deletedata:abdeghklmoqrstuvxyz|abdeghklmoqrstuvxyz
заменитьполныйтекст replacewholetext:abdghklmnortuvxyz
разделитьтекст splittext:abdeghklmoqrstuvxyz`,
  'теломакетакомпоновкиданных': `вставить insert:#n|abdeghklmnoqrsuvxyz
добавить add:abdeghklmnoqrsuvxyz
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'типобъектаxdto': `этопотомок isdescendant:#k`,
  'условноеоформление': `получить get:abdeghklmoqrstuvxyz
сдвинуть move:|#n
установитьдоступныеполя setavailablefields:#k`,
  'условноеоформлениекомпоновкиданных': `получитьидентификаторпообъекту getidbyobject:#k
получитьобъектпоидентификатору getobjectbyid:#k`,
  'файловыйпоток': `копироватьв copyto:#k
прочитать read:#k
установитьразмер setsize:abdeghklmoqrstuvxyz`,
  'форматированныйдокумент': `установитьформатированнуюстроку setformattedstring:#k
получитьтекст gettext:abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz
найтитекст findtext:abdghklmnortuvxyz|abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz|adeghklmnoqrstvxyz|adeghklmnoqrstvxyz
получитьзакладкупопозиции getpositionbookmark:#n
получитьпозициюпозакладке getbookmarkposition:#k
установитьhtml sethtml:|abdeghklmnoqstuvxyz
получитьэлементы getitems:abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz
сформироватьэлементы generateitems:abdeghklmnoqrstvxyz|abdeghklmnoqrstvxyz`,
  'фрагментдокументаdom': `пространствоименпоумолчанию isdefaultnamespace:abdghklmnortuvxyz
вставитьперед insertbefore:#k
добавитьдочерний appendchild:#k
найтиuriпространстваимен lookupnamespaceuri:abdghklmnortuvxyz
заменитьдочерний replacechild:#k
клонироватьузел clonenode:adeghklmnoqrstuvxyz
найтипрефикс lookupprefix:abdghklmnortuvxyz
удалитьдочерний removechild:#k
сравнитьпозициювдокументе comparedocumentposition:#k
узелидентичен issamenode:#k
узелравен isequalnode:#k`,
  'характеристикикомпоновкиданныхсхемызапроса': `индекс indexof:#k
добавить add:abdeghklmnqrstuvxyz
изменить change:#k
получить get:abdeghklmoqrstuvxyz`,
  'чтениеfastinfoset': `uriпространстваименатрибута attributenamespaceuri:abdeghklmoqrstuvxyz
значениеатрибута attributevalue:#s|abdghklmnortvxyz
установитьдвоичныеданные setbinarydata:abdeghklmnoqrstuvxz
имяатрибута attributename:abdeghklmoqrstuvxyz
локальноеимяатрибута attributelocalname:abdeghklmoqrstuvxyz
получитьатрибут getattribute:#s|abdghklmnortvxyz
префиксатрибута attributeprefix:abdeghklmoqrstuvxyz
типатрибута attributetype:abdeghklmoqrstuvxyz`,
  'чтениеhtml': `установитьстроку setstring:abdghklmnortuvxyz|abdghklmnortvxyz`,
  'чтениетекста': `прочитать read:#n`,
  'чтениеузловdom': `uriпространстваименатрибута attributenamespaceuri:abdeghklmoqrstuvxyz
значениеатрибута attributevalue:#s|abdghklmnortvxyz
имяатрибута attributename:abdeghklmoqrstuvxyz
локальноеимяатрибута attributelocalname:abdeghklmoqrstuvxyz
получитьатрибут getattribute:#s|abdghklmnortvxyz
префиксатрибута attributeprefix:abdeghklmoqrstuvxyz
типатрибута attributetype:abdeghklmoqrstuvxyz`,
  'элементыграфическойсхемы': `найти find:abdghklmnortuvxyz
получить get:#n`,
  'элементыпакетаотображаемыхдокументов': `вставить insert:#n
добавить add:abdghklmnortvxyz
получить get:#n
сдвинуть move:#n`,
  'ячейкимакетазаголовкаколлекциизначенийобластикомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n
сдвинуть move:#k`,
  'ячейкимакетаколлекциизначенийобластикомпоновкиданных': `вставить insert:#n
индекс indexof:#k
получить get:#n`,
};
const ARG_ALL = 'abdeghlmnoqrstuvxyz';
// Sets met often: #n a number is asked for, #b Булево, #s a string, #k — all and a value of an enumeration.
const ARG_SETS = { '*': ARG_ALL, '#n': 'adeghklmorstuvxyz', '#b': 'adeghklmoqrstuvxyz', '#s': 'abdghklmortuvxyz', '#k': 'abdeghklmnoqrstuvxyz' };
// The properties of the platform's objects: r — not for writing; else the kinds refused («Несоответствие типов»), the
// kinds of a wrong value («Недопустимое значение») and what a value taken becomes: s a string, n a number, b Булево.
const PROPERTY_PUT = {
  'списокзначений': `abdeghmnoqrstvxyz//:доступныезначения availablevalues
abdeghlmnqrstuvxyz//:типзначения valuetype`,
  'элементсписказначений': `//s:представление presentation
*//:картинка picture
#b//b:пометка check`,
  'таблицазначений': `r:колонки columns индексы indexes`,
  'колонкатаблицызначений': `r:типзначения valuetype
//s:заголовок title
/dglnqy/:имя name
#n//n:ширина width`,
  'деревозначений': `r:строки rows колонки columns`,
  'коллекциястрокдеревазначений': `r:родитель parent`,
  'строкадеревазначений': `r:родитель parent строки rows`,
  'описаниетипов': `r:квалификаторыдаты datequalifiers квалификаторыдвоичныхданных binarydataqualifiers квалификаторыстроки stringqualifiers квалификаторычисла numberqualifiers`,
  'текстовыйдокумент': `//s:используемоеимяфайла usedfilename кодязыкамакета templatelanguagecode
r:параметры parameters
/abdeghlmnoqrstuvxyz/:разделительстрок lineseparator
//b:толькопросмотр readonly`,
  'чтениеxml': `r:автономный standalone локальноеимя localname uriпространстваимен namespaceuri версияxml xmlversion типузла nodetype контекстпространствимен namespacecontext базовыйuri baseuri значение value имеетзначение hasvalue имеетимя hasname имя name имянотации notationname этопробельныесимволы iswhitespace кодировкаxml xmlencoding кодировкаисточника inputencoding публичныйидентификатор publicid префикс prefix системныйидентификатор systemid этоатрибутпоумолчанию isdefaultattribute язык lang пробельныесимволы space параметры settings этосимвольныеданные ischaracters
adeghklmnoqrstuvxyz//:игнорироватьпробелы ignorewhitespace`,
  'записьxml': `r:контекстпространствимен namespacecontext параметры settings
#b//b:отступ indent`,
  'чтениеjson': `r:текущаяпозиция currentposition текущеезначение currentvalue текущаястрока currentline типтекущегозначения currentvaluetype`,
  'записьjson': `r:параметры settings
#b//b:проверятьструктуру validatestructure`,
  'табличныйдокумент': `#b//b:автомасштаб fittopage чернобелыйпросмотр blackandwhiteview итогиснизу totalsbelow защита protection макет template итогисправа totalsright отображатьгруппировки showgroups отображатьсетку showgrid отображатьзаголовки showheaders фиксированныйфон fixedbackground сохранятьсвойстваотображения saveviewproperties толькопросмотр readonly чернобелаяпечать blackandwhite
*//:вывод output направлениеперехода stepdirection двусторонняяпечать duplexprinting направлениетекста textdirection плотностьсохраняемыхкартинок savedpicturesdensity ориентациястраницы pageorientation текущаяобласть currentarea точностьпечати printaccuracy чередованиерасположениястраниц pageplacementalternation
r:верхнийколонтитул header встроенныетаблицы embeddedtables выделенныеобласти selectedareas высотатаблицы tableheight нижнийколонтитул footer области areas параметры parameters рисунки drawings ширинатаблицы tablewidth цветтекстагруппировки grouptextcolor цветтекстазаголовков headertextcolor цветфонагруппировки цветфоназаголовков
#n//n:номерпервойстраницы firstpagenumber высотастраницы pageheight количествоэкземпляров copies полеснизу bottommargin полесверху topmargin полеслева leftmargin полесправа rightmargin размерколонтитуласверху headersize размерколонтитуласнизу footersize фиксациясверху fixedtop фиксацияслева fixedleft ширинастраницы pagewidth
//s:имяпараметровпечати printparametersname имясохраненияположенияокна windowoptionsname используемоеимяфайла usedfilename имяпринтера printername ключсохраненияположенияокна windowoptionskey ключпараметровпечати printparameterskey кодязыка languagecode кодязыкамакета templatelanguagecode
adeghklmorstvxyz//n:масштабпечати printscale экземпляровнастранице perpage
abdeghlmnoqrstvxyz//:областьпечати printarea повторятьприпечатиколонки repeatoncolumnprint повторятьприпечатистроки repeatonrowprint
adeghklmoqrstvxyz//b:разборпокопиям collate`,
  'областьячеектабличногодокумента': `abdeghlmnoqrstvxyz//:вертикальноеположение verticalalign картинка picture вертикальноеположениекартинки pictureverticalalign горизонтальноеположение horizontalalign горизонтальноеположениекартинки picturehorizontalalign шрифт font использованиерасшифровки detailsuse положениетекстаотносительнокартинки textpositionrelativetopicture размеркартинки picturesize размещениетекста textplacement режимизмененияразмераколонки columnsizechangemode узор pattern режимподсветки highlightmode типотображенияредактируемойячейки editablecellshowtype
//b:отметканезаполненного markincomplete гиперссылка hyperlink автоотметканезаполненного automarkincomplete видимость visible выделятьотрицательные marknegatives защита protection повыделеннымколонкам byselectedcolumns содержитзначение containsvalue
adeghklmorstvxyz//n:автоотступ autoindent отступ indent отступсверху topmargin отступслева leftmargin отступснизу bottommargin отступсправа rightmargin
#b//b:автовысотастроки autorowheight растягиватьпогоризонтали horizontalstretch
//s:маска mask имя name текст text параметркартинки pictureparameter параметррасшифровки detailsparameter формат format форматредактирования editformat
r:вместесоследующим staywithnext конецстраницы pagebottom началостраницы pagetop примечание comment
//n:верх top лево left низ bottom ориентациятекста textorientation право right
#n//n:весовойкоэффициентширины widthweightfactor высотастроки rowheight ширинаколонки columnwidth
*//:границаслева leftborder границаснизу bottomborder границасправа rightborder границасверху topborder заполнение filltype форматстрок formatofrows цветрамки bordercolor цветтекста textcolor цветузора patterncolor цветфона backcolor`,
  'запрос': `r:параметры parameters используемыекопиибазыданных useddatabasecopies
*//:использованиекопийбазыданных databasecopiesuse требуемаяактуальностьданных requireddatarelevance
abdeghlmnoqrstvxyz//:менеджервременныхтаблиц temptablesmanager
//s:текст text
abeghklmoqrstvxyz//:требуемоевремяактуальностиданных requireddatarelevancetime`,
  'результатзапроса': `r:времяактуальностиданных datarelevancetime данныеактуальны dataisrelevant колонки columns копиябазыданных databasecopy`,
  'менеджервременныхтаблиц': `r:таблицы tables`,
  'стандартныйпериод': `abeghlmnoqrstuvxyz//:датаначала startdate датаокончания enddate
*//:вариант variant`,
  'моментвремени': `r:ссылка ref дата date`,
  'граница': `r:видграницы boundarytype значение value`,
  'потоквпамяти': `r:доступночтение canread доступназапись canwrite доступноизменениепозиции canseek`,
  'чтениеданных': `abdghlmnortuvxyz//:кодировкатекста textencoding
//s:конвертируемыйразделительстрок convertedlinedelimiter разделительстрок linesplitter
*//:порядокбайтов byteorder
r:чтениезавершено readcompleted`,
  'записьданных': `abdghlmnortuvxyz//:кодировкатекста textencoding
//s:конвертируемыйразделительстрок convertiblesplitteroflines разделительстрок linesplitter
*//:порядокбайтов byteorder`,
  'буфердвоичныхданных': `*//:порядокбайтов byteorder
r:размер size толькочтение readonly`,
  'документdom': `r:кодировкаxml xmlencoding первыйдочерний firstchild uriпространстваимен namespaceuri базовыйuri baseuri атрибуты attributes последнийдочерний lastchild документвладелец ownerdocument дочерниеузлы childnodes предыдущийсоседний previoussibling родительскийузел parentnode имяузла nodename локальноеимя localname элементдокумента documentelement следующийсоседний nextsibling типузла nodetype кодировкаисточника inputencoding конфигурацияdom domconfig определениетипадокумента doctype
/abdghlmnortuvxyz/:значениеузла nodevalue текстовоесодержимое textcontent uriдокумента documenturi
/abdeghlmnoqrstuvxyz/:префикс prefix версияxml xmlversion
/adeghlmnoqrstuvxyz/:автономный standalone`,
  'элементdom': `r:первыйдочерний firstchild uriпространстваимен namespaceuri базовыйuri baseuri атрибуты attributes последнийдочерний lastchild документвладелец ownerdocument дочерниеузлы childnodes предыдущийсоседний previoussibling родительскийузел parentnode имяузла nodename локальноеимя localname следующийсоседний nextsibling типузла nodetype имяэлемента tagname
/abdghlmnortuvxyz/:значениеузла nodevalue текстовоесодержимое textcontent
/abdeghlmnoqrstuvxyz/:префикс prefix`,
  'хешированиеданных': `r:хешфункция hashfunction хешсумма hashsum`,
  'фабрикаxdto': `r:пакеты packages`,
  'httpзапрос': `//s:адресресурса resourceaddress
abdeghlnoqrstuvxyz//:заголовки headers`,
  'схемазапроса': `r:пакетзапросов querybatch
adeghklmnoqrstuvxyz//:режимкомпоновкиданных datacompositionmode`,
  'настройкикомпоновкиданных': `r:доступныеполявыбора selectionavailablefields родитель parent выбор selection доступныеполяотбораэлементовструктуры structureitemsfilteravailablefields дополнительныесвойства additionalproperties доступныеобъекты availableobjects доступныеполягруппировок groupavailablefields доступныеполядополнительныхотборов additionalfilteravailablefields доступныеполяотбора filteravailablefields параметрыданных dataparameters доступныеполяпараметровданных dataparametersavailablefields доступныеполяпорядка orderavailablefields отбор filter параметрывывода outputparameters пользовательскиеполя userfields порядок order структура structure условноеоформление conditionalappearance`,
  'отборкомпоновкиданных': `*//:режимотображения viewmode
r:доступныеполяотбора filteravailablefields элементы items
//s:идентификаторпользовательскойнастройки usersettingid представлениепользовательскойнастройки usersettingpresentation`,
  'объектметаданныхконфигурация': `r:использоватьобычныеформывуправляемомприложении useordinaryforminmanagedapplication адрескаталогаобновлений updatecatalogaddress вариантвстроенногоязыка scriptvariant httpсервисы httpservices интерфейсы interfaces элементыстиля styleitems webсервисы webservices основнойстиль defaultstyle использоватьуправляемыеформывобычномприложении usemanagedforminordinaryapplication хранилищевариантовотчетов reportsvariantsstorage wsссылки wsreferences картинкаосновногораздела mainsectionpicture авторскиеправа copyright режимиспользованиятабличныхпространствбазыданных databasetablespacesusemode адресинформацииоконфигурации configurationinformationaddress адресинформацииопоставщике vendorinformationaddress используемаяфункциональностьмобильногоприложения usedmobileapplicationfunctionalities бизнеспроцессы businessprocesses основнойязык defaultlanguage основнаяформанастроекотчета defaultreportsettingsform боты bots версия version включатьсправкувсодержание includehelpincontents командныйинтерфейс commandinterface внешниеисточникиданных externaldatasources рабочаяобластьначальнойстраницы homepageworkarea группыкоманд commandgroups основныероли defaultroles документы documents дополнительныесловариполнотекстовогопоиска additionalfulltextsearchdictionaries допустимыетипывходящихзапросовподелиться allowedincomingsharerequesttypes журналыдокументов documentjournals задачи tasks навигационныессылкимобильногоприложения mobileapplicationurls заставка splash имя name интерфейсклиентскогоприложения clientapplicationinterface командныйинтерфейсосновногораздела mainsectioncommandinterface комментарий comment константы constants общиеформы commonforms краткаяинформация briefinformation модульуправляемогоприложения managedapplicationmodule критерииотбора filtercriteria определяемыетипы definedtypes логотип logo хранилищеобщихнастроек commonsettingsstorage основноймакетоформленияотчета defaultreportappearancetemplate модульвнешнегосоединения externalconnectionmodule модульобычногоприложения ordinaryapplicationmodule общиекартинки commonpictures сервисыинтеграции integrationservices модульсеанса sessionmodule назначениерасширенияконфигурации configurationextensionpurpose назначенияиспользования usepurposes нумераторыдокументов documentnumerators обработки dataprocessors основнаяформаконстант defaultconstantsform общиекоманды commoncommands общиемакеты commontemplates общиемодули commonmodules общиереквизиты commonattributes основнаяформавариантаотчета defaultreportvariantform основнойинтерфейс defaultinterface основнаяформавыборапользователейсистемывзаимодействия defaultcollaborationsystemuserschoiceform основнаяформаданныхверсииисторииданных defaultdatahistoryversiondataform основнаяформаисторииизмененийисторииданных defaultdatahistorychangehistoryform основнаяформанастроекдинамическогосписка defaultdynamiclistsettingsform основнаяформаотчета defaultreportform функциональныеопции functionaloptions основнаяформапоиска defaultsearchform основнаяформаразличийверсийисторииданных defaultdatahistoryversiondifferencesform основнойрежимзапуска defaultrunmode отчеты reports пакетыxdto xdtopackages состававтономнойконфигурации standaloneconfigurationcontent параметрысеанса sessionparameters параметрыфункциональныхопций functionaloptionsparameters перечисления enums планывидоврасчета chartsofcalculationtypes планывидовхарактеристик chartsofcharacteristictypes планыобмена exchangeplans подсистемы subsystems планысчетов chartsofaccounts поддерживатьсоответствиеобъектамрасширяемойконфигурацииповнутреннимидентификаторам keepmappingtoextendedconfigurationobjectsbyids подпискинасобытия eventsubscriptions подписьмобильногоклиента mobileclientsignature подробнаяинформация detailedinformation последовательности sequences поставщик vendor префиксимен nameprefix принадлежностьобъекта objectbelonging регистрыбухгалтерии accountingregisters регистрынакопления accumulationregisters регистрырасчета calculationregisters регистрысведений informationregisters регламентныезадания scheduledjobs режимавтонумерацииобъектов objectautonumerationmode режимиспользованиямодальности modalityusemode режимиспользованиясинхронныхвызововрасширенийплатформыивнешнихкомпонент synchronousplatformextensionandaddincallusemode режимосновногоокнаклиентскогоприложения mainclientapplicationwindowmode режимсовместимости compatibilitymode режимсовместимостиинтерфейса interfacecompatibilitymode режимсовместимостирасширенияконфигурации configurationextensioncompatibilitymode режимуправленияблокировкойданных datalockcontrolmode режимхранилищадвоичныхданных binarydatastoragemode родительскиеконфигурации parentconfigurations роли roles ролиограниченияавтономнойконфигурации standaloneconfigurationrestrictionroles свойстваобъектов objectproperties синоним synonym справка help справочники catalogs стили styles требуемыеразрешениямобильногоприложения requiredmobileapplicationpermissions хранилищанастроек settingsstorages хранилищевнешнихданныхнавигационныхссылок urlexternaldatastorage хранилищенастроекданныхформ formdatasettingsstorage хранилищепользовательскихнастроекдинамическихсписков dynamiclistsusersettingsstorage хранилищепользовательскихнастроекотчетов reportsusersettingsstorage языки languages websocketклиенты websocketclients режимиспользованияблочногохранениядвоичныхданных binarydatablockstorageusemode режимиспользованиясинхронныхвызововрасширенийивнешнихкомпонент synchronousextensionandaddincallusemode дополнительнаяформавариантаотчета auxiliaryreportvariantform вариантотображенияосновногоокнаклиентскогоприложения mainclientapplicationwindowinterfacevariant дополнительнаяформаисторииизмененийисторииданных auxiliarydatahistorychangehistoryform вариантоткрытияоконклиентскогоприложения clientapplicationwindowsopenvariant дополнительнаяформанастроекотчета auxiliaryreportsettingsform дополнительнаяформавыборапользователейсистемывзаимодействия auxiliarycollaborationsystemuserschoiceform дополнительнаяформаданныхверсииисторииданных auxiliarydatahistoryversiondataform дополнительнаяформанастроекдинамическогосписка auxiliarydynamiclistsettingsform дополнительнаяформаотчета auxiliaryreportform дополнительнаяформаразличийверсийисторииданных auxiliarydatahistoryversiondifferencesform темаклиентскогоприложения clientapplicationtheme заголовок caption краткийзаголовок shortcaption цветапалитры palettecolors режимпереходанаинтерфейсверсия85 version85interfacemigrationmode действиеприотсутствииобъектоврасширяемойконфигурации actiononextendedconfigurationobjectsmissing основноедействиепроверкисвойстварасширением defaultextensionpropertycheckaction очереди queues режимиспользованиядинамическойреструктуризацииданных dynamicdatarestructuringusemode режимсокращениятипарасширениемконфигурации typereductionbyconfigurationextensionmode`,
  'цвет': `r:синий b зеленый g вид type красный r`,
  'шрифт': `r:масштаб scale зачеркивание strikeout вид type наклонный italic имя name подчеркивание underline полужирный bold размер size`,
  'информацияобошибке': `r:код code дополнительнаяинформация additionalinformation имямодуля modulename исходнаястрока sourceline номерстроки linenumber описание description причина cause`,
  'результатчтенияданных': `r:размер size маркернайден markerfound индексмаркера markerindex`,
  'сообщениепользователю': `abdehlmnoqrstuvxyz//:идентификаторназначения targetid
//s:поле field путькданным datapath текст text
abdeghlmnoqrstvyz//:ключданных datakey`,
  'xbase': `//b:автосохранение autosave отображатьудаленные showdeleted
r:индексы indexes ключ key поля fields
/abdeghlmnoqrstuvxyz/:текущийиндекс currentindex`,
  'автораздвижениесерий': `/abdeghlmnoqrstuvxyz/:все all максимум maximum минимум minimum нет none`,
  'администрированиедиапазонпортов': `#n//n:верхняяграница upperbound
#n/bnq/:нижняяграница lowerbound`,
  'анимациядиаграммы': `/abdeghlmnoqrstuvxyz/:неиспользовать dontuse авто auto использовать use`,
  'атрибутdom': `r:первыйдочерний firstchild uriпространстваимен namespaceuri базовыйuri baseuri атрибуты attributes последнийдочерний lastchild документвладелец ownerdocument дочерниеузлы childnodes предыдущийсоседний previoussibling родительскийузел parentnode имяузла nodename локальноеимя localname следующийсоседний nextsibling типузла nodetype имя name указан specified элементвладелец ownerelement являетсяидентификатором isid
/abdghlmnortuvxyz/:значениеузла nodevalue
/abdeghlmnoqrstuvxyz/:текстовоесодержимое textcontent
/abdghlmnoqrtuvxyz/:префикс prefix
abdghlmnortuvxyz//:значение value`,
  'библиотекамакетовоформлениякомпоновкиданных': `r:зеленый green арктика arctic основной main античный antique безоформления none яркий gaudy море sea сумерки twilight`,
  'вариантзаписидатыjson': `/abdeghlmnoqrstuvxyz/:локальнаядата localdate универсальнаядата universaldate локальнаядатасосмещением localdatewithoffset`,
  'вариантинтерфейсаклиентскогоприложения': `/abdeghlmnoqrstuvxyz/:версия8_5 version8_5 версия8_2 version8_2 такси taxi`,
  'вариантмасштабаклиентскогоприложения': `/abdeghlmnoqrstuvxyz/:авто auto компактный compact обычный normal`,
  'вариантмасштабаформклиентскогоприложения': `/abdeghlmnoqrstuvxyz/:авто auto компактный compact обычныйесливозможно normalifpossible обычный normal`,
  'вариантнастроеккомпоновкиданных': `abdghlmnortuvxyz//:имя name представление presentation
r:настройки settings`,
  'вариантстандартногопериода': `/abdeghlmnoqrstuvxyz/:доконцаэтогоквартала tillendofthisquarter прошлыймесяцдотакойжедаты lastmonthtillsamedate прошлыйгод lastyear вчера yesterday доконцаэтогополугодия tillendofthishalfyear доконцаэтогомесяца tillendofthismonth прошлыймесяц lastmonth прошлаянеделя lastweek доконцаэтогогода tillendofthisyear прошлыйгоддотакойжедаты lastyeartillsamedate последние7дней last7days завтра tomorrow доконцаэтойдекады tillendofthistendays следующийгод nextyear доконцаэтойнедели tillendofthisweek месяц month следующаянеделя nextweek произвольныйпериод custom этанеделя thisweek следующиймесяц nextmonth прошлаядекада lasttendays прошлаядекададотакогоженомерадня lasttendaystillsamedaynumber прошлаянеделядотакогожеднянедели lastweektillsameweekday прошлоеполугодие lasthalfyear прошлоеполугодиедотакойжедаты lasthalfyeartillsamedate следующееполугодие nexthalfyear прошлыйквартал lastquarter прошлыйкварталдотакойжедаты lastquartertillsamedate сегодня today следующаянеделядотакогожеднянедели nextweektillsameweekday следующаядекада nexttendays следующаядекададотакогоженомерадня nexttendaystillsamedaynumber следующие7дней next7days следующееполугодиедотакойжедаты nexthalfyeartillsamedate следующийгоддотакойжедаты nextyeartillsamedate следующийквартал nextquarter следующийкварталдотакойжедаты nextquartertillsamedate следующиймесяцдотакойжедаты nextmonthtillsamedate сначалаэтогогода frombeginningofthisyear сначалаэтогоквартала frombeginningofthisquarter сначалаэтогомесяца frombeginningofthismonth сначалаэтогополугодия frombeginningofthishalfyear сначалаэтойдекады frombeginningofthistendays сначалаэтойнедели frombeginningofthisweek этадекада thistendays этополугодие thishalfyear этотгод thisyear этотквартал thisquarter этотмесяц thismonth`,
  'вариантстандартнойдатыначала': `/abdeghlmnoqrstuvxyz/:началоэтогополугодия beginningofthishalfyear началоследующегомесяца beginningofnextmonth началопрошлогогода beginningoflastyear началопрошлогополугодия beginningoflasthalfyear произвольнаядата custom началоэтогогода beginningofthisyear началоследующегогода beginningofnextyear началопрошлогодня beginningoflastday началопрошлогоквартала beginningoflastquarter началопрошлогомесяца beginningoflastmonth началоэтогоквартала beginningofthisquarter началопрошлойдекады beginningoflasttendays началопрошлойнедели beginningoflastweek началоследующегодня beginningofnextday началоследующегоквартала beginningofnextquarter началоследующейдекады beginningofnexttendays началоследующегополугодия beginningofnexthalfyear началоследующейнедели beginningofnextweek началоэтогодня beginningofthisday началоэтогомесяца beginningofthismonth началоэтойдекады beginningofthistendays началоэтойнедели beginningofthisweek`,
  'видграницы': `/abdeghlmnoqrstuvxyz/:включая including исключая excluding`,
  'видзаполнениярасшифровкипостроителяотчета': `/abdeghlmnoqrstuvxyz/:расшифровка details значениягруппировок groupvalues незаполнять dontfill`,
  'видкартинки': `/abdeghlmnoqrstuvxyz/:абсолютная absolute избиблиотеки fromlib пустая empty`,
  'видподписейкдиаграмме': `/abdeghlmnoqrstuvxyz/:сериязначениепроцент seriesvaluepercent точказначениеразмер pointvaluesize точка point значение value значениепроцент valuepercent сериязначение seriesvalue значениеразмер valuesize точказначение pointvalue нет none процент percent серияразмер seriessize серия series сериязначениеразмер seriesvaluesize серияпроцент seriespercent серияточка seriespoint серияточказначение seriespointvalue серияточказначениепроцент seriespointvaluepercent серияточказначениеразмер seriespointvaluesize серияточкаразмер seriespointsize серияточкапроцент seriespointpercent точказначениепроцент pointvaluepercent точкапроцент pointpercent точкаразмер pointsize`,
  'видрамки': `/abdeghlmnoqrstuvxyz/:абсолютная absolute элементстиля styleitem`,
  'видцвета': `/abdeghlmnoqrstuvxyz/:webцвет webcolor windowsцвет windowscolor абсолютный absolute автоцвет autocolor цветпалитры palettecolor элементстиля styleitem`,
  'видшрифта': `/abdeghlmnoqrstuvxyz/:windowsшрифт windowsfont элементстиля styleitem абсолютный absolute автошрифт autofont`,
  'влияниеразмеранапузырекдиаграммы': `/abdeghlmnoqrstuvxyz/:уменьшениедиаметра decreasediameter увеличениедиаметра increasediameter уменьшениеплощади decreasearea увеличениеплощади increasearea`,
  'вложеннаясхемакомпоновкиданных': `abdghlmnortuvxyz//:заголовок title имя name
r:настройки settings`,
  'выбранноеполекомпоновкиданных': `#b//b:использование use
//s:заголовок title
*//:поле field режимотображения viewmode
r:родитель parent`,
  'выбранныеполякомпоновкиданных': `//s:представлениепользовательскойнастройки usersettingpresentation идентификаторпользовательскойнастройки usersettingid
r:доступныеполявыбора selectionavailablefields элементы items
*//:режимотображения viewmode`,
  'выражениеупорядочиваниякомпоновкиданных': `*//:типупорядочивания ordertype
abdghlmnortuvxyz//:выражение expression
adeghklmnoqrstuvxyz//:автоупорядочивание autoorder`,
  'вычисляемоеполесхемыкомпоновкиданных': `abdghlmnortuvxyz//:выражение expression заголовок title выражениепредставления presentationexpression путькданным datapath
r:выраженияупорядочивания orderexpressions ограничениеиспользования userestriction оформление appearance параметрыредактирования editparameters
abdeghlmnqrstuvxyz//:типзначения valuetype`,
  'графическаясхема': `#n//n:вертикальныйшагсетки gridverticalstep горизонтальныйшагсетки gridhorizontalstep полеснизу bottommargin полесверху topmargin полесправа rightmargin полеслева leftmargin
*//:вывод output двусторонняяпечать duplexprinting ориентациястраницы pageorientation режимотрисовкисетки drawgridmode режимразмещениянастранице fitpagemode цветфона backcolor
#b//b:чернобелаяпечать blackandwhite использоватьсетку gridenabled
//s:используемоеимяфайла usedfilename
r:элементыграфическойсхемы graphicalschemaitems`,
  'действиеэлементарезультатаглобальногопоиска': `*//:картинка picture
abdghlmnortuvxyz//:текст text`,
  'диаграмма': `*//:анимация animation режимредактированиязначений valueseditmode автораздвижениесерий autoseriesseparation сериянаоситочек pointsaxisseries рамкаподписей labelborder положениеподписей labellocation соединениеточекприпропущенныхзначениях pointsconnectionacrossskippedvalues цветтекстаподписей labeltextcolor активнаясерия activeseries отображениеподсказкизначений valuestooltipshowmode активнаяточка activepoint видподписей labeltype влияниеразмеранапузырек bubblesizing источникзначенийоситочек pointsaxisvaluessource соединениеточек pointsconnection заполнениеподсказкизначений valuestooltipfilltype источникзначенияразмерапузырька bubblesizevaluesource использованиенечисловыхзначений nonnumericvalueuse линиисоединениязначенийпосериям valuesbyseriesconnectionlines максимумсерий maxseries ориентация orientation отображатьвсплывающуюинформационнуюлиниюзначений showvaluespopupreferenceline отображениезначенияизмерительнойдиаграммы gaugechartvaluerepresentation отображениеотрицательныхзначенийпузырьковойдиаграммы bubblechartnegativevaluesshowmode палитрацветов colorpalette положениеподписейшкалызначенийизмерительнойдиаграммы gaugechartvaluesscalelabelslocation порядокотображенияточекгоризонтальнойгистограммы barchartpointsorder порядоксерийвлегенде seriesorderinlegend типдиаграммы charttype рамка border режимвыделения selectionmode шрифтподписей labelfont режимполупрозрачности semitransparencymode режимпробелов spacemode режимсглаживания splinemode соединениезначенийпосериям valuesbyseriesconnection цветвтулкиизмерительнойдиаграммы gaugebushcolor цветконцаградиентнойпалитры gradientpaletteendcolor цветначалаградиентнойпалитры gradientpalettestartcolor цветрамки bordercolor цветрамкиподписей labelbordercolor цветсоединениязначенийпосериям valuesbyseriesconnectioncolor цветфона backcolor цветфонаподписей labelbackcolor
#b//b:автотранспонирование autotransposition автоминимальноезначение autominvalue автомаксимальноезначение automaxvalue подписишкалызначенийизмерительнойдиаграммывдольшкалы gaugechartvaluesscalelabelsarcdirection автоустановкаименсерий autoserieslabels автоустановкаименточек autopointlabels автоустановкатекстасерий autoseriestext автоустановкатекстаточек autopointtext градиент gradient обновление refreshenabled пропускатьбазовоезначение hidebasevalue окантовка outline прозрачныйфон transparent прозрачныйфонподписей transparentlabel свет light сериивстроках seriesinrows
#n//n:высотагорлаворонки funnelneckheight конечныйуголизмерительнойдиаграммы endgaugeangle минимальныйразмерпузырька minbubblesize размерпузырькапоумолчанию defaultbubblesize количествоточек pointcount базовоезначение basevalue внутреннийрадиускольцевойдиаграммы donutchartinnerradius количествосерий seriescount максимальноезначение maxvalue максимальныйразмерпузырька maxbubblesize максимумсерийколичество maxseriescount максимумсерийпроцент maxseriespercent минимальноезначение minvalue натяжениесглаживания splinestrain начальныйуголизмерительнойдиаграммы begingaugeangle ширинагорлаворонки funnelneckwidth пробелыворонки funnelspace процентполупрозрачности semitransparencypercent
adeghklmorstvxyz//n:конечныйугол endangle глубинаобъемнойдиаграммы chart3ddepth начальныйугол beginangle
r:информационныелиниизначений valuesreferencelines полосыизмерительнойдиаграммы gaugechartqualitybands дополнительнаяосьзначений additionalvaluesaxis информационныеинтервалыточек pointsreferencebands информационныеинтервалызначений valuesreferencebands информационныелинииточек pointsreferencelines источникданных datasource областьзаголовка titlearea областьлегенды legendarea областьпостроения plotarea описаниепалитрыцветов colorpalettedescription описаниепалитрыцветовинформационныхинтервалов referencebandscolorpalettedescription осьзначений valuesaxis осьточек pointsaxis своднаясерия summaryseries серии series точки points
//s:разделительподписей labeldelimiter форматпроцентоввподписях labelpercentformat форматзначенийвподписях labelvalueformat
abdeghlmnoqrstvxyz//:общаясерияразмерапузырька bubblesizecommonseries
#n/q/:толщинавтулкиизмерительнойдиаграммы gaugebushthickness толщинашкалыизмерительнойдиаграммы gaugethickness`,
  'диаграммаганта': `#b//b:окантовка outline автоопределениеполногоинтервала autodetectwholeinterval автоустановкатекстаточек autopointtext автоустановкатекстасерий autoseriestext обновление refreshenabled вертикальнаяпрокрутка verticalscroll отображатьпустыезначения showemptyvalues прозрачныйфон transparent
*//:растягиваниеповертикали verticalstretch шагредактированияинтервала intervaleditstep цветрамки bordercolor единицапериодическоговарианта periodicvariantunit отображениеинтервала intervalrepresentation отображениетекстазначения valuetextrepresentation отображениетекстаинтервала intervaltextrepresentation поддержкамасштаба scalekeeping рамка border цветфона backcolor
r:точки points областьзаголовка titlearea колонкиданных datacolumns серии series интервалыфона backgroundintervals конецполногоинтервала endofwholeinterval областьлегенды legendarea началополногоинтервала beginofwholeinterval областьпостроения plotarea
abeghlmnoqrstvxyz//:начальнаяграницаредактированияинтервала intervaleditbeginborder конечнаяграницаредактированияинтервала intervaleditendborder
#n//n:кратностьпериодическоговарианта periodicvariantrepetition`,
  'документpdf': `r:типфайла filetype вложения attachments страницы pages`,
  'документнаподписаниевгосключе': `abdeghlmnoqrstuvxz//:данные data
//s:имя name описание description`,
  'допустимаядлина': `/abdeghlmnoqrstuvxyz/:фиксированная fixed переменная variable`,
  'допустимыйзнак': `/abdeghlmnoqrstuvxyz/:любой any неотрицательный nonnegative`,
  'доступныеобъектынастройкикомпоновкиданных': `r:элементы items`,
  'доступныепараметрыкомпоновкиданных': `r:элементы items`,
  'доступныеполякомпоновкиданных': `r:элементы items`,
  'доступныйпараметркомпоновкиданных': `r:заголовок title быстрыйвыбор quickchoice использование use вложенныепараметры subparameters связьпотипу typelink видимость visible выборгруппиэлементов choicefoldersanditems доступенсписокзначений valuelistallowed запрещатьнезаполненныезначения denyincompletevalues маска mask параметр parameter типзначения valuetype формавыбора choiceform форматредактирования editformat
abdeghmnoqrstuvxyz//:доступныезначения availablevalues`,
  'заполнениеподсказкизначенийдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto всезначенияточки allpointvalues однозначение singlevalue`,
  'запросвыборасхемызапроса': `adeghklmnoqrstuvxyz//:автопорядок autoorder выбиратьразрешенные selectallowed общиеитоги overall
r:контрольныеточкиитогов totalcalculationfields выраженияитогов totalexpressions доступныетаблицы availabletables индекс index индексы indexes колонки columns операторы operators полявыборакомпоновкиданных datacompositionselectionfields порядок order характеристики characteristics
abdghlmnortuvxyz//:таблицадлядобавления tabletoadd таблицадляпомещения placementtable`,
  'звуковоеоповещение': `/abdeghlmnoqrstuvxyz/:нет none поумолчанию default`,
  'значениепараметрамакетакомпоновкиданных': `//s:имя name`,
  'значениепараметранастроеккомпоновкиданных': `r:значениявложенныхпараметров nestedparametervalues родитель parent
//s:идентификаторпользовательскойнастройки usersettingid представлениепользовательскойнастройки usersettingpresentation
#b//b:использование use
*//:параметр parameter режимотображения viewmode`,
  'значенияпараметроввыводакомпоновкиданных': `r:доступныепараметры availableparameters элементы items`,
  'значенияпараметровданныхкомпоновкиданных': `r:доступныепараметры availableparameters доступныеполяпараметров parameteravailablefields элементы items`,
  'индекссхемызапроса': `r:выраженияиндекса indexexpressions
adeghklmnoqrstuvxyz//:уникальный unique`,
  'использованиегруппиэлементов': `/abdeghlmnoqrstuvxyz/:группы folders группыиэлементы foldersanditems элементы items`,
  'использованиекопийбазыданных': `/abdeghlmnoqrstuvxyz/:авто auto использоватьтолькокопии usecopiesonly использоватьпреимущественнокопии preferusecopies неиспользоватькопии dontusecopies`,
  'использованиенечисловыхзначенийдиаграммы': `/abdeghlmnoqrstuvxyz/:какноль aszero авто auto пропускать skip`,
  'использованиепараметракомпоновкиданных': `/abdeghlmnoqrstuvxyz/:авто auto всегда always`,
  'использованиесобытияжурналарегистрации': `#b//b:использование use`,
  'использованиеусловногооформлениякомпоновкиданных': `/abdeghlmnoqrstuvxyz/:использовать use неиспользовать dontuse`,
  'источникданныхмакетакомпоновкиданных': `//s:имя name строкасоединения connectionstring`,
  'источникзначенийоситочекдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto серия series точки points`,
  'источникзначенияразмерапузырькадиаграммы': `/abdeghlmnoqrstuvxyz/:нет none общаясерия commonseries следующаясерия nextseries`,
  'картинка': `r:вид type наборвариантов variantset`,
  'квалификаторыдаты': `r:частидаты datefractions`,
  'квалификаторыдвоичныхданных': `r:длина length допустимаядлина allowedlength`,
  'квалификаторыстроки': `r:длина length допустимаядлина allowedlength`,
  'квалификаторычисла': `r:допустимыйзнак allowedsign разрядность digits разрядностьдробнойчасти fractiondigits`,
  'кодировкаxbase': `/abdeghlmnoqrstuvxyz/:ansi ansi oem oem`,
  'коллекцияэлементовструктурынастроеккомпоновкиданных': `//s:представлениепользовательскойнастройки usersettingpresentation идентификаторпользовательскойнастройки usersettingid
*//:режимотображения viewmode`,
  'колонкарезультатазапроса': `r:типзначения valuetype ширина width имя name`,
  'компоновщикнастроеккомпоновкиданных': `r:фиксированныенастройки fixedsettings настройки settings пользовательскиенастройки usersettings`,
  'конструкторзапроса': `#b//b:автодобавлениепредставлений autoappendpresentations режимкомпоновкиданных datacompositionmode
/abdeghlmnoqrstuvxyz/:текст text`,
  'контекстпространствименxml': `r:пространствоименпоумолчанию defaultnamespace глубина depth`,
  'конфигурациядокументаdom': `r:именапараметров parameternames`,
  'конфигурацияпостроителяdom': `r:именапараметров parameternames`,
  'линия': `r:типлинии linetype отступ gap толщина width`,
  'макетгруппировкисхемыкомпоновкиданных': `abdghlmnortuvxyz//:имягруппировки groupname макет template
r:полягруппировки groupfields
*//:типмакета templatetype`,
  'макетзаголовкаколлекциизначенийобластикомпоновкиданных': `r:ячейки cells`,
  'макетколлекциизначенийобластикомпоновкиданных': `r:ячейки cells`,
  'макеткомпоновкиданных': `*//:требуемаяактуальностьданных requireddatarelevance
r:макеты templates значенияпараметров parametervalues наборыданных datasets источникиданных datasources связинаборовданных datasetlinks тело body
abeghklmoqrstuvxyz//:требуемоевремяактуальностиданных requireddatarelevancetime`,
  'макетполейитогасхемыкомпоновкиданных': `r:полягруппировки1 groupfields1 полягруппировки2 groupfields2
abdghlmnortuvxyz//:имягруппировки1 groupname1 макет template имягруппировки2 groupname2
*//:типмакета1 templatetype1 типмакета2 templatetype2`,
  'макетполясхемыкомпоновкиданных': `abdghlmnortuvxyz//:поле field макет template`,
  'максимумсерий': `/abdeghlmnoqrstuvxyz/:процент percent незадано notdefined ограничено limited`,
  'менеджердополнительныхнастроекаутентификации': `r:списокпроверкираскрытияпароля passwordcompromisechecklist`,
  'менеджерсистемывзаимодействия': `r:стандартныепользователи standardusers`,
  'направлениесортировки': `/abdeghlmnoqrstuvxyz/:убыв desc возр asc`,
  'направлениесортировкикомпоновкиданных': `/abdeghlmnoqrstuvxyz/:возр asc убыв desc`,
  'настройкивосстановленияпароля': `//s:токендоступа accesstoken парольsmtp smtppassword адрессервераsmtp smtpserveraddress заголовок header имяотправителя sendername пользовательsmtp smtpuser навигационнаяссылкавосстановленияпароля passwordrecoveryurl навигационнаяссылкапомощи helpurl отправитель from текстсообщенияhtml htmlmessagetext
#n//n:длительностьблокировкизапросаобновлениякодаподтверждения verificationcoderefreshrequestlockduration срокдействиякодаподтверждения verificationcodeeffectiveperiod длинакодаподтверждения verificationcodelength максимальноеколичествонеуспешныхпопытокпроверкикодаподтверждения maxunsuccessfulverificationcodevalidationattemptscount портsmtp smtpport
*//:аутентификацияпотокену tokenauthentication способвосстановленияпароля passwordrecoverymethod
#b//b:использоватьssl usessl толькозащищеннаяаутентификацияsmtp smtpsecureauthenticationonly отображатьгиперссылкупомощи showhelphyperlink`,
  'настройкиисторииданных': `adeghklmnoqrstuvxyz//:использование use
abdeghlnoqrstuvxyz//:использованиеполей fieldsuse`,
  'настройкиклиентскогоприложения': `*//:вариантоткрытияоконклиентскогоприложения clientapplicationwindowsopenvariant вариантинтерфейсаклиентскогоприложения clientapplicationinterfacevariant вариантмасштабаформклиентскогоприложения clientapplicationformscalevariant вариантмасштабаклиентскогоприложения clientapplicationscalevariant вариантотображенияосновногоокнаклиентскогоприложения mainclientapplicationwindowinterfacevariant темаклиентскогоприложения clientapplicationtheme режимоткрытияформприложения applicationformsopenningmode скоростьклиентскогосоединения clientconnectionspeed
#b//b:отображатьпанелинавигацииидействий shownavigationandactionspanels отображатьпанельразделов showsectionspanel`,
  'настройкикомандногоинтерфейса': `*//:отображениепанелиразделов sectionspanelrepresentation`,
  'настройкисериализацииjson': `//b:сериализовыватьмассивыкакобъекты serializearraysasobjects`,
  'настройкисоставаинтерфейсаклиентскогоприложения': `r:верх top низ bottom лево left право right`,
  'настройкитаблицыдинамическогосписка': `abdeghlmnoqrstvxyz//:отображениетаблицы tablerepresentation пользовательскиенастройки usersettings фиксированныенастройки fixedsettings`,
  'областьзаголовкадиаграммыганта': `/abdeghlmnoqrstuvxyz/:верх top лево left право right низ bottom прозрачныйфон transparent рамка border текст text расположение placement цветрамки bordercolor цветтекста textcolor цветфона backcolor шрифт font`,
  'областьзаголовкасводнойдиаграммы': `/abdeghlmnoqrstuvxyz/:прозрачныйфон transparent рамка border расположение placement текст text цветрамки bordercolor цветтекста textcolor цветфона backcolor шрифт font`,
  'областьлегендыдиаграммыганта': `/abdeghlmnoqrstuvxyz/:лево left верх top право right низ bottom прозрачныйфон transparent прокрутка scrolling рамка border расположение placement цветрамки bordercolor цветфона backcolor цветтекста textcolor шрифт font`,
  'областьлегендысводнойдиаграммы': `/abdeghlmnoqrstuvxyz/:прозрачныйфон transparent цветтекста textcolor рамка border прокрутка scrolling расположение placement цветрамки bordercolor цветфона backcolor шрифт font`,
  'областьпостроениядиаграммыганта': `*//:линиисвязей linklines цветлинийсвязей linklinescolor размещениетекста textplacement отображатьданные showdata отображатьтекстточек showpointstext цветзаграницейполногоинтервала outboundwholeintervalcolor
r:шкалавремени timescale`,
  'областьпостроениясводнойдиаграммы': `*//:ориентацияметокгоризонтальнойшкалы horizontalscalelabelsorientation`,
  'ограничениеиспользованияполясхемыкомпоновкиданных': `adeghklmnoqrstuvxyz//:порядок order группировка group условие condition поле field`,
  'операторвыбратьсхемызапроса': `r:выбираемыеполя selectedfields выраженияотборакомпоновкиданных datacompositionfilterexpressions группировка group источники sources отбор filter таблицыдляизменения tablesforupdate
adeghklmnoqrstuvxyz//:выбиратьдляизменения selectforupdate выбиратьразличные selectdistinct
abdeghklmoqrstvxyz//:количествополучаемыхзаписей retrievedrecordscount
*//:типобъединения uniontype`,
  'описаниезащитыотопасныхдействий': `adeghklmnoqrstuvxyz//:предупреждатьобопасныхдействиях unsafeoperationwarnings`,
  'описаниеиспользованиясобытиядоступжурналарегистрации': `bdeghlmnoqrstuvxyz/a/:полярегистрации loggedfields полядоступа accessfields
abdghlmnortuvxyz/e/:объект object`,
  'описаниеиспользованиясобытияотказвдоступежурналарегистрации': `bdeghlmnoqrstuvxyz/a/:полярегистрации loggedfields
abdghlmnortuvxyz/e/:объект object`,
  'описаниемакетасхемыкомпоновкиданных': `abdghlmnortuvxyz//:имя name
r:параметры parameters`,
  'описаниеотображаемогообъектаpdf': `/abdeghlmnoqrstvxyz/:объект object
adeghklmorstvxyz//n:верх top лево left высота height номерстраницы pagenumber ширина width
abdghlmnortvxyz//:имя name`,
  'описаниепалитрыцветовдиаграммы': `*//:палитрацветов colorpalette цветконцаградиентнойпалитры gradientpaletteendcolor цветначалаградиентнойпалитры gradientpalettestartcolor`,
  'описаниеподписиpdf': `adeghklmorstvxyz//n:верх top высота height лево left номерстраницы pagenumber ширина width
#b//b:блокировкадокумента documentlock
*//:типподписи signaturetype разрешениядоступаизменения modificationaccesspermissions
r:дата date
//s:имя name
abdeghlmnoqrstvxyz//:сертификат certificate`,
  'описаниесистемылинейныхуравнений': `//n:колонкакоэффициентоввсвязях factorsinrelationscolumn колонкакоэффициентоввузлах factorsinnodescolumn`,
  'ориентациядиаграммы': `/abdeghlmnoqrstuvxyz/:югвосток southeast югзапад southwest`,
  'осьдиаграммы': `*//:способопределенияминимальногозначения minvaluedetectionmethod`,
  'отборобсужденийсистемывзаимодействия': `abeghlmnoqrstuvxyz//:датаначала startdate
//s:внешнийидентификатор externalid ключ key
abdeghlmnoqrstvxyz//:интеграция integration контекстобсуждения conversationcontext
adeghklmoqrstvxyz//b:групповое group отображаемое displayed
#n//n:количество count
#b//b:контекстноеобсуждение contextconversation текущийпользовательявляетсяучастником currentuserismember
*//:направлениесортировки sortdirection`,
  'отборсообщенийсистемывзаимодействия': `#n//n:количество count
abdeghlmnoqrstvxyz//:после after
*//:обсуждение conversation направлениесортировки sortdirection`,
  'отображатьвсплывающуюинформационнуюлиниюдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto неотображать dontshow отображать show`,
  'отображениевремениэлементовпланировщика': `/abdeghlmnoqrstuvxyz/:времяначала begintime неотображать dontdisplay времяначалаиконца beginandendtime`,
  'отображениезначенийсводнойдиаграммы': `/abdeghlmnoqrstuvxyz/:значенияпоследнегоуровня lastlevelvalues всезначения allvalues`,
  'отображениезначенияизмерительнойдиаграммы': `/abdeghlmnoqrstuvxyz/:сектор sector стрелка needle`,
  'отображениеинтерваладиаграммыганта': `/abdeghlmnoqrstuvxyz/:градиент gradient объемный threedimensional ромб rhomb плоский flat`,
  'отображениеотрицательныхзначенийпузырьковойдиаграммы': `/abdeghlmnoqrstuvxyz/:инвертированныйцветфона invertedbackcolor прозрачныйфон transparent неотображать dontshow помодулю abs`,
  'отображениепанелиразделов': `/abdeghlmnoqrstuvxyz/:картинка picture картинкаитекст pictureandtext картинкасверхуитекст pictureontopandtext картинкаслеваитекст pictureonleftandtext текст text`,
  'отображениеподсказкизначенийдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto неотображать dontshow отображатьдляближайшего showfornearestvalue отображатьпринаведении showonhover`,
  'отображениетекстазначениядиаграммыганта': `/abdeghlmnoqrstuvxyz/:неотображать none право right`,
  'отображениетекстаинтерваладиаграммыганта': `/abdeghlmnoqrstuvxyz/:отображать show авто auto неотображать dontshow`,
  'оформляемоеполекомпоновкиданных': `*//:поле field
#b//b:использование use`,
  'оформляемыеполякомпоновкиданных': `r:доступныеполяоформляемыхполей appearancefieldsavailablefields элементы items`,
  'пакетxdto': `r:зависимости dependencies uriпространстваимен namespaceuri квалифицированнаяформаатрибута attributeformqualified квалифицированнаяформаэлемента elementformqualified корневыесвойства rootproperties`,
  'пакетотображаемыхдокументов': `*//:вывод output двусторонняяпечать duplexprinting точностьпечати printaccuracy
//s:заголовок title имяпринтера printername
#n//n:количествоэкземпляров copies
#b//b:разборпокопиям collate
r:состав content`,
  'палитрацветовдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto градиентная gradient желтая yellow зеленая green мягкая soft мягкаяадаптивная softadaptive насыщенная rich синяя blue оранжевая orange палитра32 palette32 палитра8 palette8 пастельная pastel произвольная custom серая gray теплая warm холодная cold яркая bright`,
  'параграфформатированногодокумента': `*//:горизонтальноеположение horizontalalign типпараграфа paragraphtype
#n//n:междустрочныйинтервал linespacing отступ indent
r:закладкаконца endbookmark закладканачала beginbookmark элементы items`,
  'параметрсхемыкомпоновкиданных': `abdghlmnortuvxyz//:выражение expression заголовок title имя name параметрфункциональныхопций functionaloptionsparameter
adeghklmnoqrstuvxyz//:включатьвдоступныеполя includeinavailablefields доступенсписокзначений valuelistallowed запрещатьнезаполненныезначения denyincompletevalues ограничениеиспользования userestriction
abdeghlmnqrstuvxyz//:типзначения valuetype
*//:использование use
r:параметрыредактирования editparameters`,
  'параметрызаписиjson': `r:использоватьдвойныекавычки usedoublequotes переносстрок newlines символыотступа paddingsymbols экранироватьамперсанд escapeampersand экранированиесимволов escapecharacters экранироватьодинарныекавычки escapesinglequotes экранироватьразделителистрок escapelineterminators экранироватьслеш escapeslash экранироватьугловыескобки escapeanglebrackets`,
  'параметрызаписиxml': `r:кодировка encoding символыотступа indentchars версия version отступатрибутов indentattributes отступ indent`,
  'параметрымонопольногорежима': `abdghlmnortvxyz//:сообщение message
adeghklmnoqrstvxyz//:разрешитьзавершатьприначалесеанса allowterminationatsessionstart`,
  'параметрырегистрацииинформационнойбазысистемывзаимодействия': `//s:адресэлектроннойпочты email адрессервера serveraddress имяинформационнойбазы infobasename кодактивации activationcode`,
  'параметрысканированиядокументов': `#b//b:белыйфондокумента whitebackgrounddocument прямоугольныйдокумент rectangulardocument разрешитьавтозахват allowautocapture сканированиесериями scanseries
*//:проверкакачества qualitycheck фильтрыобработки processingfilters режимопределенияориентации orientationdetectionmode`,
  'параметрычтенияxml': `r:пробельныесимволы space версия version игнорироватьинструкцииобработки ignoreprocessinginstructions игнорироватькомментарии ignorecomments игнорироватьобъявлениеxml ignorexmldeclaration игнорироватьпробельныесимволы ignorewhitespace игнорироватьтипдокумента ignoredocumenttype использоватьигнорируемыепробельныесимволы useignorablewhitespace секцииcdataкактекст cdatasectionastext типпроверкиправильности validationtype язык lang`,
  'переносстрокjson': `/abdeghlmnoqrstuvxyz/:unix unix windows windows авто auto нет none`,
  'планировщик': `//b:отображатьперенесенныезаголовки showwrappedheaders автоминимальнаявысотастроки autorowminheight выравниватьграницыэлементовпошкалевремени alignitemboundariesbytimescale автоминимальнаяширинаколонки autocolumnminwidth отображатьперенесенныезаголовкишкалывремени showwrappedtimescaleheaders отображатьтекущуюдату showcurrentdate
//s:форматперенесенныхзаголовковшкалывремени wrappedtimescaleheaderformat
*//:единицапериодическоговарианта periodicvariantunit поведениеэлементовпринедостаткеместа itemsbehaviorwhenspaceinsufficient отображениевремениэлементов itemstimerepresentation цветлиний linecolor рамка border цветтекста textcolor типтекстановыхэлементов newitemstexttype цветфона backcolor цветрамки bordercolor шрифт font
#n//n:кратностьпериодическоговарианта periodicvariantrepetition отступсконцапереносашкалывремени timescalewrapendindent минимальнаяширинаколонки mincolumnwidth минимальнаявысотастроки minrowheight отступсначалапереносашкалывремени timescalewrapbeginindent
adeghklmoqrstvxyz//b:фиксироватьзаголовокизмерений fixdimensionsheader фиксироватьзаголовокшкалывремени fixtimescaleheader
r:измерения dimensions интервалыфона backgroundintervals текущиепериодыотображения currentrepresentationperiods шкалавремени timescale элементы items`,
  'поведениеэлементовпланировщикапринедостаткеместа': `/abdeghlmnoqrstuvxyz/:сворачиватьэлементы collapseitems отображатьвсеэлементы showallitems`,
  'поддержкамасштабадиаграммыганта': `/abdeghlmnoqrstuvxyz/:фиксированная fixed период period авто auto вседанные alldata`,
  'поддержкамасштабасводнойдиаграммы': `/abdeghlmnoqrstuvxyz/:всезначения allvalues количествозначений valuescount минимальнаяширина minimumwidth`,
  'полеитогасхемыкомпоновкиданных': `abdghlmnortuvxyz//:путькданным datapath выражение expression
r:группировки groups`,
  'положениеподписейкдиаграмме': `/abdeghlmnoqrstuvxyz/:крайавто edgeauto крайвнутри edgeinside авто auto край edge правониз bottomright левоверх topleft правоверх topright левониз bottomleft свободноеместо emptyspace указываетсялевоиверх topandleftspecified центр center`,
  'положениеподписейшкалызначенийизмерительнойдиаграммы': `/abdeghlmnoqrstuvxyz/:нашкале atscale внутришкалы insidescale`,
  'положениешкалывремени': `/abdeghlmnoqrstuvxyz/:низ bottom верх top право right лево left`,
  'порядокбайтов': `/abdeghlmnoqrstuvxyz/:littleendian littleendian bigendian bigendian`,
  'порядоккомпоновкиданных': `r:доступныеполяпорядка orderavailablefields элементы items
//s:идентификаторпользовательскойнастройки usersettingid представлениепользовательскойнастройки usersettingpresentation
*//:режимотображения viewmode`,
  'порядокотображенияточекгоризонтальнойгистограммы': `/abdeghlmnoqrstuvxyz/:снизувверх bottomtotop авто auto сверхувниз toptobottom`,
  'порядоксерийвлегендедиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto обратный reverse прямой direct`,
  'построительdom': `r:конфигурацияdom domconfig`,
  'построительзапроса': `*//:добавлениепредставлений presentationadding
r:выбранныеполя selectedfields доступныеполя availablefields измерения dimensions отбор filter порядок order параметры parameters результат result
abdeghlmnoqrstvxyz//:источникданных datasource
/abdeghlmnoqrstuvxyz/:текст text`,
  'построительотчета': `r:отбор filter выбранныеполя selectedfields параметры parameters измеренияколонки columndimensions доступныеполя availablefields измерениястроки rowdimensions порядок order результат result условноеоформление conditionalappearance
#b//b:автодетальныезаписи autodetailrecords выводитьзаголовокотчета putreportheader выводитьдетальныезаписи putdetailrecords отображатьсостояние showstatus выводитьобщиеитоги putoveralls выводитьподвалотчета putreportfooter выводитьподвалтаблицы puttablefooter выводитьшапкутаблицы puttableheader обрабатыватьпрерываниепользователя processuserinterruption
*//:размещениеитоговвколонках totalsplacementoncolumns размещениеизмеренийвколонках dimensionsplacementoncolumns размещениеитоговвстроках totalsplacementonrows добавлениепредставлений presentationadding заполнениерасшифровки detailfilltype размещениереквизитовизмеренийвстроках dimensionattributeplacementinrows размещениеизмеренийвстроках dimensionsplacementonrows размещениереквизитовизмеренийвколонках dimensionattributeplacementincolumns
//s:текстзаголовка headertext
/abdeghlmnoqrstuvxyz/:текст text
abdeghlmnoqrstvxyz//:источникданных datasource макетоформления appearancetemplate
abdeghlmnoqrstvxyz/u/:макет template`,
  'поток': `r:доступночтение canread доступназапись canwrite доступноизменениепозиции canseek`,
  'пробельныесимволыxml': `/abdeghlmnoqrstuvxyz/:сохранять preserve поумолчанию default`,
  'проверкакачествасканированиядокументов': `/abdeghlmnoqrstuvxyz/:непроверять dontcheck требоватьсреднеепредупреждатьнижевысокого requiremediumwarnbelowhigh предупреждатьнижесреднего warnbelowmedium предупреждатьнижевысокого warnbelowhigh требоватьвысокое requirehigh`,
  'процессорвыводарезультатакомпоновкиданныхвколлекциюзначений': `#b//b:отображатьпроцентвывода showoutputpercent`,
  'процессорвыводарезультатакомпоновкиданныхвтабличныйдокумент': `#b//b:отображатьпроцентвывода showoutputpercent
/abdeghlmnoqrstvxyz/:оформлениезначений valueappearance`,
  'разрешениядоступаизмененияpdf': `/abdeghlmnoqrstuvxyz/:заполнениеподписание fillingsigning нет none заполнениеподписаниеаннотирование fillingsigningannotation`,
  'рамка': `r:типрамки bordertype вид type толщина width`,
  'расписаниеэлементапланировщика': `//n:деньнеделивмесяце weekdayinmonth периодмесяцев monthsperiod деньвмесяце dayinmonth количествоповторов repeatcount периодлет yearsperiod периоднедель weeksperiod периодповторадней daysrepeatperiod`,
  'расположениевложенныхэлементоврезультатакомпоновкиданных': `/abdeghlmnoqrstuvxyz/:вертикально vertically горизонтально horizontally`,
  'растягиваниеповертикалидиаграммыганта': `/abdeghlmnoqrstuvxyz/:нерастягивать none растягиватьстроки stretchrows растягиватьстрокииданные stretchrowsanddata`,
  'расчетсистемлинейныхуравнений': `abdeghlmnoqrstuxyz//:источникданныхсвязей relationdatasource источникданныхузлов nodedatasource
#n//n:использованиевычислительныхресурсов computationalresourcesusage границаизмененияалгоритмарешения algorithmselectionborder количествоитераций iterationcount требуемаяточность adequateaccuracy
/adeghlmoqrstuvxyz/b:использоватьсменуметодарешения usesolutionmethodchange
//n:колонкапеременныевсвязях variablesinrelationscolumn колонкауравнениявсвязях equationsinrelationscolumn колонкауравнениявузлах equationsinnodescolumn
r:описаниясистем systemsdescription`,
  'режимвыделениядиаграммы': `/abdeghlmnoqrstuvxyz/:выделениеточек pointsselection авто auto нет none выделениезначений valuesselection`,
  'режимопределенияориентациисканированиядокументов': `/abdeghlmnoqrstuvxyz/:ландшафт landscape порасположениюдокумента bydocumentposition попервойстраницесерии byfirstpageinseries погоризонтальнымстрокамтекста byhorizontaltextlines портрет portrait`,
  'режимоткрытияформприложения': `/abdeghlmnoqrstuvxyz/:закладки tabs отдельныеокна singlewindows`,
  'режимотображенияэлементанастройкикомпоновкиданных': `/abdeghlmnoqrstuvxyz/:быстрыйдоступ quickaccess авто auto обычный normal недоступный inaccessible`,
  'режимотрисовкисеткиграфическойсхемы': `/abdeghlmnoqrstuvxyz/:линии lines нерисовать none точки dots шахматнаясетка chess`,
  'режимполупрозрачностидиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto автоматическийрасчет autocalculate использовать use неиспользовать dontuse`,
  'режимпробеловдиаграммы': `/abdeghlmnoqrstuvxyz/:нет none полнаяширина full половинаширины half`,
  'режимразмещениянастранице': `/abdeghlmnoqrstuvxyz/:авто auto поширинестраницы pagewidth пропорционально proportionally`,
  'режимредактированиязначенийдиаграммы': `/abdeghlmnoqrstuvxyz/:авто auto использовать use неиспользовать dontuse`,
  'режимсглаживаниядиаграммы': `/abdeghlmnoqrstuvxyz/:гладкаякривая smoothcurve нет none`,
  'рисуноктабличногодокумента': `//b:автоотметканезаполненного automarkincomplete выводитьнапечать print выделятьотрицательные marknegatives гиперссылка hyperlink защита protection отметканезаполненного markincomplete
#b//b:авторазмер autosize границасверху topborder границаслева leftborder границасправа rightborder границаснизу bottomborder
abdeghlmnoqrstvxyz//:горизонтальноеположение horizontalalign вертикальноеположение verticalalign размещениетекста textplacement узор pattern шрифт font
#n//n:верх top высота height лево left ширина width
adeghklmorstvxyz//n:отступснизу bottommargin отступсправа rightmargin отступсверху topmargin отступслева leftmargin отступ indent
r:содержитзначение containsvalue типзначения valuetype типрисунка drawingtype форматредактирования editformat элементуправления control
*//:линия line цветлинии linecolor цветтекста textcolor цветузора patterncolor цветфона backcolor
//n:ориентациятекста textorientation
//s:параметррасшифровки detailsparameter текст text`,
  'своднаядиаграмма': `r:серии series областьзаголовка titlearea областьлегенды legendarea ресурсы resources областьпостроения plotarea поля fields точки points реквизиты attributes
*//:отображениезначенийточек pointsvaluesshowmode видподписей labeltype горизонтальнаяподдержкамасштаба horizontalscalekeeping цветтекстаподписей labeltextcolor рамка border цветтекстаобластейполей fieldareastextcolor отображениезначенийсерий seriesvaluesshowmode положениеподписей labellocation цветрамки bordercolor режимпробелов spacemode цветфона backcolor типсводнойдиаграммы pivotcharttype цветфонаобластейполей fieldareasbackcolor
#b//b:градиент gradient окантовка outline свет light отображатьполя showfields прозрачныйфон transparent прозрачныйфонобластейполей fieldareastransparent
//s:форматпроцентоввподписях percentlabelformat разделительподписей labeldelimiter форматзначенийвподписях valuelabelformat
#n//n:количествозначенийгоризонтальнойшкалы horizontalscalevaluecount минимальнаяшириназначениягоризонтальнойшкалы horizontalscalevalueminwidth`,
  'связьнаборовданныхмакетакомпоновкиданных': `//s:наборданныхприемник destinationdataset наборданныхисточник sourcedataset выражениеисточник sourceexpression выражениеприемник destinationexpression начальноевыражение startexpression условиесвязи linkconditionexpression параметр parameter
adeghklmnoqrstuvxyz//:разрешенсписокпараметров parameterlistallowed
*//:типсвязи linktype`,
  'связьнаборовданныхсхемыкомпоновкиданных': `abdghlmnortuvxyz//:наборданныхприемник destinationdataset выражениеприемник destinationexpression выражениеисточник sourceexpression наборданныхисточник sourcedataset параметр parameter начальноевыражение startexpression условиесвязи linkconditionexpression
adeghklmnoqrstuvxyz//:разрешенсписокпараметров parameterlistallowed обязательная required`,
  'связьпотипу': `r:элементсвязи linkitem путькданным datapath`,
  'связьпотипукомпоновкиданных': `r:поле field элементсвязи linkitem`,
  'сериализаторxdto': `r:фабрика factory`,
  'сериидиаграммыганта': `r:родитель parent`,
  'сериядиаграммы': `/abdeghlmnoqrstuvxyz/:режимредактированиязначений valueseditmode индикатор indicator группанакопления stackgroup значение value используемаяосьзначений usedvalueaxis раздвигать separate форматзначенийвподписях labelvalueformat линия line маркер marker типграфическогопредставления graphicalrepresentationtype отображатьграфическоепредставлениеданныхвдиаграмме showgraphicaldatarepresentationinchart отображатьграфическоепредставлениеданныхвлегендедиаграммы showgraphicaldatarepresentationinchartlegend форматвтаблицеданных datatableformat приоритетцвета colorpriority расшифровка details текст text типнакопления stacktype форматпроцентоввподписях labelpercentformat цвет color
r:линиитренда trendlines своднаясерия summaryseries`,
  'сертификатклиентаmacos': `r:способвыборасертификатаmacos macoscertificateselectmode`,
  'сертификатклиентаwindows': `r:способвыборасертификатаwindows windowscertificateselectmode`,
  'сертификатклиентаос': `r:способвыборасертификатаос oscertificateselectmode`,
  'системнаяинформация': `r:оперативнаяпамять ram вариантприложения appvariant версияос osversion версияприложения appversion идентификаторклиента clientid информацияпрограммыпросмотра useragentinformation процессор processor типплатформы platformtype`,
  'скоростьклиентскогосоединения': `/abdeghlmnoqrstuvxyz/:обычная normal низкая low`,
  'совместноеиспользованиеприложенийсистемывзаимодействия': `r:приложения applications
/abdghlmnoqrstvy/:сопоставлениепользователей usermatching
#b//b:сопоставлениеконтекстовобсуждений conversationcontextmatching`,
  'составформначальнойстраницы': `r:леваяколонка leftcolumn праваяколонка rightcolumn`,
  'способвыборасертификатаmacos': `/abdeghlmnoqrstuvxyz/:авто auto выбирать choose`,
  'способвыборасертификатаwindows': `/abdeghlmnoqrstuvxyz/:авто auto выбирать choose`,
  'способвыборасертификатаос': `/abdeghlmnoqrstuvxyz/:авто auto выбирать choose`,
  'стандартнаядатаначала': `abeghlmnoqrstuvxyz//:дата date
*//:вариант variant`,
  'схемаxml': `abdeghlmnoqrstvxyz//:аннотация annotation завершенностьпоумолчанию finaldefault блокировкапоумолчанию blockdefault документdom domdocument формаэлементовпоумолчанию elementformdefault формаатрибутовпоумолчанию attributeformdefault
r:схема schema контейнер container компоненты components корневойконтейнер rootcontainer типкомпоненты componenttype аннотации annotations элементdom domelement uriпространстваименсхемыдлясхемыxml schemaforschemanamespaceuri директивы directives объявленияатрибутов attributedeclarations объявлениянотаций notationdeclarations объявленияэлементов elementdeclarations определениягруппатрибутов attributegroupdefinitions схемадлясхемыxml schemaforschema определениягруппмоделей modelgroupdefinitions определенияограниченийидентичности identityconstraintdefinitions определениятипов typedefinitions содержимое content
abdghlmnortuvxyz//:префикссхемыдлясхемыxml schemaforschemaprefix
abdghlmnortvxyz//:версия version расположениесхемы schemalocation пространствоимен targetnamespace язык lang`,
  'схемакомпоновкиданных': `r:макетызаголовковгруппировок groupheadertemplates вариантынастроек settingvariants вложенныесхемыкомпоновкиданных nesteddatacompositionschemas вычисляемыеполя calculatedfields источникиданных datasources макеты templates параметры parameters макетыгруппировок grouptemplates макетыполейитога totalfieldstemplates макетыполей fieldtemplates наборыданных datasets настройкипоумолчанию defaultsettings поляитога totalfields связинаборовданных datasetlinks`,
  'текстdom': `r:этопробельныесимволыэлемента iselementcontentwhitespace первыйдочерний firstchild uriпространстваимен namespaceuri базовыйuri baseuri атрибуты attributes последнийдочерний lastchild документвладелец ownerdocument дочерниеузлы childnodes предыдущийсоседний previoussibling родительскийузел parentnode имяузла nodename локальноеимя localname следующийсоседний nextsibling типузла nodetype размер length полныйтекст wholetext
/abdghlmnortuvxyz/:значениеузла nodevalue текстовоесодержимое textcontent данные data
/abdeghlmnoqrstuvxyz/:префикс prefix`,
  'типдиаграммы': `/abdeghlmnoqrstuvxyz/:изометрическаянепрерывная ceilgraph биржевая stock гистограммаснакоплениемгоризонтальная stackedbar биржеваясвеча openhighlowclose гистограммаснакоплением stackedcolumn изометрическая bargraph радарныйграфиксобластяминормированный radarnormalizedarea вогнутаяповерхность concavesurface водопад waterfall воронка funnel изометрическаялента tapegraph воронканормированная normalizedfunnel гистограмманормированнаяобъемная normalizedcolumn3d воронканормированнаяобъемная normalizedfunnel3d воронкаобъемная funnel3d графиксобластяминормированный normalizedarea круговаяобъемная pie3d поверхность surface выпуклаяповерхность convexsurface гистограммаобъемная column3d гистограммагоризонтальнаяобъемная bar3d гистограмма column гистограммагоризонтальная bar графиксобластямиинакоплением stackedarea гистограмманормированная normalizedcolumn гистограмманормированнаягоризонтальная normalizedbar графикснакоплением stackedline гистограмманормированнаягоризонтальнаяобъемная normalizedbar3d гистограммаснакоплениемгоризонтальнаяобъемная stackedbar3d гистограммаснакоплениемобъемная stackedcolumn3d график line графикпошагам step графиксобластями area затененнаяповерхность shadedsurface измерительная gauge изометрическаяпирамида pyramidgraph каркаснаяповерхность wireframesurface кольцевая donut кольцеваяобъемная donut3d круговая pie пузырьковая bubble радарныйграфик radarline радарныйграфикснакоплением radarstackedline радарныйграфиксобластями radararea радарныйграфиксобластямиинакоплением radarstackedarea сотовая honeycomb точечная scatter`,
  'типдобавленияпредставлений': `/abdeghlmnoqrstuvxyz/:недобавлять dontadd добавлять add`,
  'типединицышкалывремени': `/abdeghlmnoqrstuvxyz/:день day год year квартал quarter месяц month минута minute неделя week час hour секунда second`,
  'типкомпонентыxs': `/abdeghlmnoqrstuvxyz/:аннотация annotation определениегруппымодели modelgroupdefinition включение include фасетперечисления enumerationfacet информацияприложения appinfo группамодели modelgroup документация documentation фрагмент particle импорт import определениегруппыатрибутов attributegroupdefinition использованиеатрибута attributeuse максимальновключающийфасет maxinclusivefacet максимальноисключающийфасет maxexclusivefacet маска wildcard определениесоставноготипа complextypedefinition минимальновключающийфасет mininclusivefacet объявлениенотации notationdeclaration минимальноисключающийфасет minexclusivefacet определениеxpath xpathdefinition объявлениеатрибута attributedeclaration фасетминимальнойдлины minlengthfacet объявлениеэлемента elementdeclaration схема schema определениеограниченияидентичности identityconstraintdefinition определениепростоготипа simpletypedefinition переопределение redefine фасетдлины lengthfacet фасетобразца patternfacet фасетколичестваразрядовдробнойчасти fractiondigitsfacet фасетмаксимальнойдлины maxlengthfacet фасетобщегоколичестваразрядов totaldigitsfacet фасетпробельныхсимволов whitespacefacet`,
  'типлиниидиаграммы': `/abdeghlmnoqrstuvxyz/:сплошная solid пунктирточкаточка dashdotteddotted нетлинии none пунктир dashed пунктирточка dashdotted точечная dotted`,
  'типмакетаобластикомпоновкиданных': `/abdeghlmnoqrstuvxyz/:общийитогзаголовок overallheader заголовок header заголовокиерархии hierarchicalheader общийитогподвал overallfooter подвал footer подвалиерархии hierarchicalfooter`,
  'типобъединениясхемызапроса': `/abdeghlmnoqrstuvxyz/:объединить union объединитьвсе unionall`,
  'типобъектаxdto': `r:uriпространстваимен namespaceuri абстрактный abstract базовыйтип basetype имя name открытый open последовательный sequenced свойства properties смешанный mixed упорядоченный ordered`,
  'типплатформы': `/abdeghlmnoqrstuvxyz/:android_arm android_arm linux_x86_64 linux_x86_64 android_arm_64 android_arm_64 android_x86 android_x86 android_x86_64 android_x86_64 aurora_arm aurora_arm aurora_arm64 aurora_arm64 aurora_x86 aurora_x86 aurora_x86_64 aurora_x86_64 ios_arm ios_arm ios_arm_64 ios_arm_64 linux_arm64 linux_arm64 linux_e2k linux_e2k linux_x86 linux_x86 macos_x86 macos_x86 macos_x86_64 macos_x86_64 windows_x86 windows_x86 windows_x86_64 windows_x86_64 winrt_arm winrt_arm winrt_x86 winrt_x86 winrt_x86_64 winrt_x86_64`,
  'типподписиpdf': `/abdeghlmnoqrstuvxyz/:сертифицирующая certifying утверждающая approving`,
  'типпроверкиxml': `/abdeghlmnoqrstuvxyz/:определениетипадокумента documenttypedefinition нетпроверки novalidate схемаxml xmlschema`,
  'типразмещенияизмерений': `/abdeghlmnoqrstuvxyz/:отдельно separately вместе together отдельноитольковитогах separatelyandintotalsonly`,
  'типразмещенияитогов': `/abdeghlmnoqrstuvxyz/:подвал footer заголовок header заголовокиподвал headerandfooter толькоподвал footeronly`,
  'типразмещенияреквизитовизмерений': `/abdeghlmnoqrstuvxyz/:вместесизмерениями withdimensions вместе together отдельно separately`,
  'типрамкиэлементауправления': `/abdeghlmnoqrstuvxyz/:двойная double безрамки withoutborder вдавленная indented выпуклая embossed двойноеподчеркивание doubleunderline одинарная single подчеркивание underline скругленная rounded чертасверху overline`,
  'типсводнойдиаграммы': `/abdeghlmnoqrstuvxyz/:гистограмма column гистограммаобъемная column3d`,
  'типсвязинаборовданныхкомпоновкиданных': `/abdeghlmnoqrstuvxyz/:внутренняя inner внешняя outer`,
  'типсоединениязначенийпосериямдиаграммы': `/abdeghlmnoqrstuvxyz/:нет none соединениекраев edgesconnection`,
  'типсоединенияточекдиаграммы': `/abdeghlmnoqrstuvxyz/:несоединять dontconnect авто auto соединять connect`,
  'типсоединенияточекприпропущенныхзначенияхдиаграммы': `/abdeghlmnoqrstuvxyz/:нет none авто auto соединениенепропущенных connectunskippedvalues соединениесбазовымзначением connectwithbasevalue`,
  'типтекстановыхэлементовпланировщика': `/abdeghlmnoqrstuvxyz/:строка string форматированнаястрока formattedstring`,
  'типузлаxml': `/abdeghlmnoqrstuvxyz/:конецсущности endentity атрибут attribute текст text инструкцияобработки processinginstruction секцияcdata cdatasection комментарий comment началоэлемента startelement конецэлемента endelement ничего none нотация notation объявлениеxml xmldeclaration определениетипадокумента documenttypedefinition пробельныесимволы whitespace ссылканасущность entityreference сущность entity`,
  'типфайладокументаpdf': `/abdeghlmnoqrstuvxyz/:pdf pdf pdf_a_1 pdf_a_1 pdf_a_3 pdf_a_3 pdf_a_2 pdf_a_2`,
  'типэлементарезультатакомпоновкиданных': `/abdeghlmnoqrstuvxyz/:начало begin конец end началоиконец beginandend`,
  'токендоступа': `#n//n:времяжизни lifetime времясоздания creationtime
//s:идентификатор id эмитент issuer ключсопоставленияпользователя usermatchingkey`,
  'точкидиаграммыганта': `r:родитель parent`,
  'требуемаяактуальностьданных': `/abdeghlmnoqrstuvxyz/:авто auto актуальные relevant любые any`,
  'условноеоформлениекомпоновкиданных': `//s:представлениепользовательскойнастройки usersettingpresentation идентификаторпользовательскойнастройки usersettingid
r:доступныеполяотбора filteravailablefields доступныеполяполей fieldsavailablefields элементы items
*//:режимотображения viewmode`,
  'файловыйпоток': `r:доступночтение canread доступназапись canwrite доступноизменениепозиции canseek`,
  'форматированныйдокумент': `r:элементы items`,
  'фрагментдокументаdom': `r:первыйдочерний firstchild uriпространстваимен namespaceuri базовыйuri baseuri атрибуты attributes последнийдочерний lastchild документвладелец ownerdocument дочерниеузлы childnodes предыдущийсоседний previoussibling родительскийузел parentnode имяузла nodename локальноеимя localname следующийсоседний nextsibling типузла nodetype
/abdghlmnortuvxyz/:значениеузла nodevalue
/abdghlmnoqrstuvxyz/:текстовоесодержимое textcontent
/abdeghlmnoqrstuvxyz/:префикс prefix`,
  'хешфункция': `/abdeghlmnoqrstuvxyz/:crc32 crc32 md5 md5 pbkdf2sha256 pbkdf2sha256 sha1 sha1 sha256 sha256 sha512 sha512 гост2012_256 gost2012_256 гост2012_512 gost2012_512`,
  'частидаты': `/abdeghlmnoqrstuvxyz/:время time датавремя datetime дата date`,
  'чтениеfastinfoset': `r:автономный standalone локальноеимя localname uriпространстваимен namespaceuri версияxml xmlversion типузла nodetype контекстпространствимен namespacecontext базовыйuri baseuri значение value имеетзначение hasvalue имеетимя hasname имя name имянотации notationname этопробельныесимволы iswhitespace кодировкаxml xmlencoding кодировкаисточника inputencoding публичныйидентификатор publicid префикс prefix системныйидентификатор systemid пробельныесимволы space этоатрибутпоумолчанию isdefaultattribute язык lang этосимвольныеданные ischaracters`,
  'чтениеузловdom': `r:автономный standalone локальноеимя localname uriпространстваимен namespaceuri версияxml xmlversion типузла nodetype контекстпространствимен namespacecontext базовыйuri baseuri значение value имеетзначение hasvalue имеетимя hasname имя name имянотации notationname этопробельныесимволы iswhitespace кодировкаxml xmlencoding кодировкаисточника inputencoding публичныйидентификатор publicid префикс prefix системныйидентификатор systemid этоатрибутпоумолчанию isdefaultattribute язык lang пробельныесимволы space этосимвольныеданные ischaracters`,
  'шаблоннастройкивторогофакторааутентификации': `//s:имя name методhttpзапросанааутентификацию authenticationhttprequestmethod методhttpзапросанапроверкурезультатааутентификации authenticationresultverificationhttprequestmethod
*//:httpзапроснапроверкурезультатааутентификации authenticationresultverificationhttprequest httpзапроснааутентификацию httpauthenticationrequest текстдляокнааутентификации authenticationwindowtext
#n/bn/:длинакодаподтверждения verificationcodelength времявводаподтверждения verificationvaliditytime количествонеуспешныхпопытокдоувеличенияинтервалаповтораподтверждения unsuccessfulattemptscountbeforeincreaseverificationrepeatinterval
#b//b:активен active
#n/q/:максимальноеколичествонеуспешныхпопыток maxunsuccessfulattemptscount
#n//n:минимальныйинтервалповтораподтверждения minverificationrepeatinterval
#n/bnq/:увеличенныйминимальныйинтервалповтораподтверждения increasedminverificationrepeatinterval`,
  'шагредактированияинтерваладиаграммыганта': `/abdeghlmnoqrstuvxyz/:авто auto час hour год year день day квартал quarter месяц month минута minute неделя week секунда second`,
  'шкалавремени': `*//:положение location цветфона backcolor цветтекста textcolor
#b//b:прозрачныйфон transparent
r:элементы items`,
  'экранированиесимволовjson': `/abdeghlmnoqrstuvxyz/:символывнеascii notasciisymbols нет none символывнеbmp symbolsnotinbmp`,
  'элементбиблиотекимакетовоформлениякомпоновкиданных': `r:представление presentation имя name`,
  'элементнастройкиоформления': `//s:заголовок title
//b:использование use
r:имя name типзначения valuetype`,
  'элементпакетаотображаемыхдокументов': `abdghlmnortuvxyz//:данные data
//s:наименование title`,
  'элементрезультатаглобальногопоиска': `abdghlmnortuvxyz//:видпоиска searchtype описание description представление presentation
r:действия actions
*//:картинка picture`,
  'элементрезультатакомпоновкиданных': `r:значенияпараметров parametervalues макеты templates
//s:макет template
#n//n:процентвывода outputpercent
*//:расположениевложенныхэлементов nesteditemslayout типэлемента itemtype`,
  'элементсоставатабличногопространствабазыданных': `*//:метаданные metadata`,
  'элементусловногооформлениякомпоновкиданных': `r:отбор filter поля fields оформление appearance
//s:идентификаторпользовательскойнастройки usersettingid представление presentation представлениепользовательскойнастройки usersettingpresentation
#b//b:использование use
*//:использоватьвгруппировке useingroup использоватьвзаголовке useinheader использоватьвзаголовкеобщегоитога useinoverallheader использоватьвзаголовкеполей useinfieldsheader использоватьвзаголовкеполейресурсов useinresourcefieldsheader использоватьвзаголовкеполейресурсовобщегоитога useinoverallresourcefieldsheader использоватьвиерархическойгруппировке useinhierarchicalgroup использоватьвотборе useinfilter использоватьвобщемитоге useinoverall использоватьвпараметрах useinparameters режимотображения viewmode`,
  'ячейкамакетазаголовкаколлекциизначенийобластикомпоновкиданных': `abdghlmnortuvxyz//:имя name заголовок title
abdeghlmnqrstuvxyz//:типзначения valuetype`,
  'ячейкамакетаколлекциизначенийобластикомпоновкиданных': `abdghlmnortuvxyz//:колонка column`,
  'файл': `r:имя name имябезрасширения basename полноеимя fullname путь path расширение extension`,
};

let ARG_TABLES = null;
function argTables() {
  if (ARG_TABLES) return ARG_TABLES;
  ARG_TABLES = new Map(Object.entries(ARG_REFUSED).map(([type, rows]) => {
    const methods = new Map();
    for (const row of rows.split('\n')) {
      const at = row.indexOf(':'), refused = row.slice(at + 1).split('|').map((p) => (ARG_SETS[p] ?? p));
      for (const name of row.slice(0, at).split(' ')) methods.set(name, refused);
    }
    return [type, methods];
  }));
  return ARG_TABLES;
}

/** The letter of a value's kind, '' for one of a kind not asked about (it is taken as fit). */
export function argKind(x) {
  switch (x.k) {
    case 'str': return x.v.trim() === '' ? 'e' : /^\s*(\d{8}|\d{12}|\d{14})\s*$/.test(x.v) ? '' : /^\s*[-+]?\d+([.,]\d+)?\s*$/.test(x.v) ? 'q' : 's';
    case 'num': return 'n';
    case 'bool': return 'b';
    case 'undef': return x.mock || x.empty ? '' : 'u';
    case 'null': return 'z';
    case 'date': return 'd';
    case 'type': return 't';
    case 'typedesc': return 'o';
    case 'mdenum': return x.mock ? '' : 'x';
    case 'array': return x.valueTable ? 'v' : x.valueList ? 'l' : x.fixed || x.tabular || x.columns || x.treeRows || x.queryParams || x.ofItem || x.dcsItems || x.part ? '' : 'a';
    case 'struct': return x.fixed || x.dcsType || x.owner || x.ofData || x.columns || x.listItem ? '' : x.isMap ? 'm' : 'r';
    case 'rec': return !x.exactType ? '' : /^УникальныйИдентификатор$/i.test(x.type) ? 'g' : /^ДвоичныеДанные$/i.test(x.type) ? 'y' : /^ХранилищеЗначения$/i.test(x.type) ? 'h' : '';
    default: return '';
  }
}

/** What the parameters of a method refuse: [letters of the first, of the second…], or undefined. type: '*' a function of the global context. */
export function argRefusals(type, l) {
  const methods = argTables().get(type);
  return methods && methods.get(l);
}

let PROPERTY_TABLES = null;
/** How a property of a type takes a value: { readOnly } or { refused, wrong, to }; undefined when it was not asked about. */
export function propertyPut(type, l) {
  PROPERTY_TABLES ||= new Map(Object.entries(PROPERTY_PUT).map(([name, rows]) => {
    const properties = new Map();
    for (const row of rows.split('\n')) {
      const at = row.indexOf(':'), code = row.slice(0, at);
      const [refused, wrong, to] = code.split('/').map((p) => (ARG_SETS[p] ?? p));
      for (const p of row.slice(at + 1).split(' ')) properties.set(p, code === 'r' ? { readOnly: true } : { refused, wrong, to });
    }
    return [name, properties];
  }));
  const properties = PROPERTY_TABLES.get(type);
  return properties && properties.get(l);
}

const PLATFORM_ENTRIES = new Map();
/** The type of the platform by its name, lower case: { entry, methods, properties } by Russian and English names; null when the catalog has none. */
export function platformEntry(type) {
  if (PLATFORM_ENTRIES.has(type)) return PLATFORM_ENTRIES.get(type);
  const catalog = globalThis.BslPlatformCatalog, entry = catalog && catalog.t[type];
  if (!catalog) return null;
  const by = (list) => { const out = new Map(); for (const [ru, x] of Object.entries(list || {})) { out.set(ru, x); if (x[1]) out.set(String(x[1]).toLowerCase(), x); } return out; };
  const out = entry ? { entry, methods: by(entry.m), properties: by(entry.p) } : null;
  // Left out by the help: a body is an element as any other, its type has the methods of them all.
  if (out && type === 'элементтелоhtml') { const own = platformEntry('элементhtml'); out.methods = own.methods; for (const [n, x] of own.properties) if (!out.properties.has(n)) out.properties.set(n, x); }
  // Taken by 1C though its help leaves it out (8.3.27).
  if (out && type === 'чтениеxml') for (const n of ['найтиuriпространстваимен', 'lookupnamespaceuri']) out.methods.set(n, ['НайтиURIПространстваИмен', 'LookupNamespaceURI', 31, 1, 1, ['Строка']]);
  PLATFORM_ENTRIES.set(type, out);
  return out;
}

// Where 1C 8.5.4 differs from its help: of 1840 methods asked, those it takes for functions and for procedures.
const HELP_FUNCTIONS = new Set('чтениеjson.закрыть табличныйдокумент.получитькомпактныйдокумент выборкаизрезультатазапроса.сбросить фабрикаxdto.привести объектметаданныхконфигурация.естьизменениярасширениямиконфигурации группанастройкисоставаинтерфейсаклиентскогоприложения.добавить преобразованиеxsl.преобразовать графическаясхема.прочитать наборсхемxml.удалить бизнеспроцессыменеджер.типвсессылкиточекмаршрутабизнеспроцессов выделенныеобластитабличногодокумента.сдвинуть ячейкимакетаколлекциизначенийобластикомпоновкиданных.вставить ячейкимакетаколлекциизначенийобластикомпоновкиданных.индекс ячейкимакетаколлекциизначенийобластикомпоновкиданных.количество таблицыдляизменениясхемызапроса.добавить'.split(' '));
// Methods 1C refuses with «Недостаточно фактических параметров» where its help says a parameter may be left out: as many it wants.
const HELP_LEAST = new Map(`
библиотекамакетовоформлениякомпоновкиданных.индекс.1
библиотекамакетовоформлениякомпоновкиданных.найти.1
выбранныеполякомпоновкиданных.получитьидентификаторпообъекту.1
выражениясхемызапроса.добавить.1
вычисляемоеполесхемыкомпоновкиданных.установитьдоступныезначения.1
диаграмма.заполнитьцветасерий.1
двоичныеданные.записать.1
диаграмма.установитьпалитру.1
диаграммаганта.свернутьсерию.2
диаграммаганта.свернутьточку.2
доступныеполякомпоновкиданных.получитьобъектпоидентификатору.1
значенияпараметроввыводакомпоновкиданных.получитьидентификаторпообъекту.1
значенияпараметроввыводакомпоновкиданных.получитьобъектпоидентификатору.1
значенияпараметровданныхкомпоновкиданных.найтизначениепараметра.1
значенияпараметровданныхкомпоновкиданных.получитьидентификаторпообъекту.1
значенияпараметровданныхкомпоновкиданных.получитьобъектпоидентификатору.1
индексысхемызапроса.сдвинуть.2
картинка.преобразовать.1
клиентскоеприложение.установитькраткийзаголовок.1
коллекциявложенийpdf.индекс.1
коллекциявложенийpdf.найти.1
коллекциядоступныхобъектовнастройкикомпоновкиданных.найти.1
коллекциядоступныхпараметровкомпоновкиданных.найти.1
коллекциядоступныхполейкомпоновкиданных.найти.1
коллекцияидентификаторовприложенийсистемывзаимодействия.добавить.1
коллекцияидентификаторовприложенийсистемывзаимодействия.содержит.1
коллекцияизмеренийпланировщика.найти.1
макетобластикомпоновкиданных.вставить.2
менеджеристорииданных.удалитьверсии.1
менеджеркопийбазыданных.включитьанализзапросов.2
менеджеркопийбазыданных.получитьинформациюобиспользованиибазыданныхкопии.1
менеджерработысречью.получитьмодельсинтезавовременноехранилище.1
менеджерработысречью.удалитьмодельсинтезадляинформационнойбазы.1
менеджерработысречью.установитьмодельсинтезадляинформационнойбазы.1
менеджерсистемыаналитики.установитьадрессерверасистемыаналитики.1
менеджерсистемывзаимодействия.отменитьсовместноеиспользованиеприложенийабонента.1
менеджерсистемывзаимодействия.получитьвыгрузкуданных.1
менеджерсистемывзаимодействия.получитьобсуждение.1
менеджерсистемывзаимодействия.получитьприложение.1
менеджерсистемывзаимодействия.получитьсообщение.1
менеджерсистемывзаимодействия.установитьсовместноеиспользованиеприложенийабонента.1
менеджертабличныхпространствбазыданных.найтипоизмененномусоставуиндексов.1
менеджерхранилищадвоичныхданных.установитьрежимразмещениякопийданныхвхранилищедвоичныхданных.1
условноеоформление.вставить.3
условноеоформлениекомпоновкиданных.получитьидентификаторпообъекту.1
условноеоформлениекомпоновкиданных.получитьобъектпоидентификатору.1
файловыйпоток.перейти.2
`.trim().split(/\s+/).map((x) => [x.slice(0, x.lastIndexOf('.')), Number(x.slice(x.lastIndexOf('.') + 1))]));
/** The least number of arguments of a method when the help has it wrong, else 0. */
export const platformLeast = (type, l) => HELP_LEAST.get(type + '.' + l) || 0;
const HELP_PROCEDURES = new Set('записьузловdom.закрыть чтениеданных.начатьчтениецелого32 менеджеркриптографии.проверитьметкувремени типобъектаxdto.проверить'.split(' '));
/** Whether a method of a type of the platform is a procedure; undefined when the help has no such method. */
export function platformProcedure(type, l) {
  const entry = platformEntry(type), m = entry && entry.methods.get(l);
  if (!m) return undefined;
  const key = type + '.' + m[0].toLowerCase();
  return HELP_PROCEDURES.has(key) || (!(m[2] & 1) && !HELP_FUNCTIONS.has(key));
}

let PLATFORM_TYPES = null;
/** Whether the platform has a type of that name (Тип("Имя")); true when there is no catalog to ask. */
export function platformType(name) {
  const catalog = globalThis.BslPlatformCatalog;
  if (!catalog) return true;
  if (!PLATFORM_TYPES) {
    PLATFORM_TYPES = new Set('строка string число number булево boolean дата date null неопределено undefined тип type объектметаданных metadataobject управляемаяформа managedform поленадписиформы команднаяпанельформы'.split(' '));
    for (const [l, x] of Object.entries(catalog.t)) { PLATFORM_TYPES.add(l); if (x.e) PLATFORM_TYPES.add(x.e.toLowerCase()); }
  }
  return PLATFORM_TYPES.has(name.toLowerCase());
}

const ARG_NUMBER = ARG_SETS['#n'], ARG_BOOLEAN = ARG_SETS['#b'];
// Objects and enumerations a parameter takes beside a string or a number: whether this one does is not recorded.
const ARG_BESIDE = /^(КодировкаТекста|ПозицияВПотоке|ТипУзлаXML)\.|поток|stream|^параметры|settings$|областьячеек|табличныйдокумент|буфер/i;
// A string that is a Булево.
export const ARG_YES = /^\s*(да|нет|истина|ложь|true|false|yes|no)\s*$/i;
/** An argument as the parameter takes it: a number of a string or Булево, Булево of a number. */
export function argConverted(refused, x) {
  if (refused === ARG_BOOLEAN && x.k === 'str' && ARG_YES.test(x.v)) return { k: 'bool', v: /^\s*(да|истина|true|yes)\s*$/i.test(x.v) };
  if (refused === ARG_NUMBER) {
    if (x.k === 'bool') return { k: 'num', v: x.v ? 1 : 0 };
    if (x.k === 'str' && /^\s*[-+]?\d+([.,]\d+)?\s*$/.test(x.v)) return { k: 'num', v: Number(x.v.replace(',', '.')) };
  } else if (refused === ARG_BOOLEAN && x.k === 'num') return { k: 'bool', v: x.v !== 0 };
  return x;
}

// A value known to be neither a number nor what becomes one: an object of the platform, a collection, a value of an enumeration.
const argObject = (x) => !x.mock && (x.k === 'enum' ? x.field == null : x.k === 'rec' ? !!(x.exactType || x.host) : ['array', 'struct', 'md', 'manager', 'module'].includes(x.k));

/** The number of the first argument of a refused kind, 0 when all fit. */
export function refusedArg(refusals, values, method = '') {
  // An element may stand beside its number here.
  const element = /^(удалить|delete|сдвинуть|move|индекс|indexof|найти|find|содержит|contains|добавить|add|вставить|insert)/.test(method), global = method === '*';
  for (let i = 0; i < refusals.length && i < values.length; i++) {
    const x = values[i];
    if (!x || x.omitted || !refusals[i]) continue;
    const kind = argKind(x);
    // A value of an enumeration is no number and no Булево; whether another parameter takes it is not known.
    if (kind) { if (refusals[i].includes(kind) && !(kind === 's' && refusals[i] === ARG_BOOLEAN && ARG_YES.test(x.v))) return i + 1; continue; }
    if (!refusals[i].includes('k') || !argObject(x) || (x.k !== 'enum' && (element || (global && !refusals[i].includes('s'))))) continue;
    // A parameter that takes a number or a Булево and no string has no object beside it.
    if (refusals[i].includes('s') ? !(refusals[i].includes('n') && refusals[i].includes('b')) : (!ARG_BESIDE.test(x.k === 'enum' ? x.text : x.type || ''))) return i + 1;
  }
  return 0;
}

const CANON_PRIMITIVES = { 'строка': 'Строка', string: 'Строка', 'число': 'Число', number: 'Число', 'булево': 'Булево', boolean: 'Булево', 'дата': 'Дата', date: 'Дата',
  'неопределено': 'Неопределено', undefined: 'Неопределено', null: 'Null', 'тип': 'Тип', type: 'Тип' };
const CANON_OBJECTS = [['Справочник', 'Catalog'], ['Документ', 'Document'], ['Перечисление', 'Enum'], ['ПланВидовХарактеристик', 'ChartOfCharacteristicTypes'], ['ПланСчетов', 'ChartOfAccounts'],
  ['ПланВидовРасчета', 'ChartOfCalculationTypes'], ['БизнесПроцесс', 'BusinessProcess'], ['Задача', 'Task'], ['ПланОбмена', 'ExchangePlan']];
let CANON_TYPES = null;
/** The name of a type as the platform writes it: Строка for СТРОКА and String, СправочникСсылка.Валюты for CatalogRef.Валюты; a name it does not know as it is. */
export function canonType(name) {
  const l = name.toLowerCase(), dot = l.indexOf('.');
  if (dot < 0 && Object.hasOwn(CANON_PRIMITIVES, l)) return CANON_PRIMITIVES[l];
  const catalog = globalThis.BslPlatformCatalog;
  if (!CANON_TYPES || CANON_TYPES.of !== catalog) {
    CANON_TYPES = { of: catalog, types: new Map(), objects: new Map() };
    for (const x of Object.values((catalog && catalog.t) || {})) for (const key of [x.n, x.e]) if (key && !/[.<]/.test(key)) CANON_TYPES.types.set(key.toLowerCase(), x.n);
    for (const [ru, en] of CANON_OBJECTS) for (const [end, by] of [['Ссылка', 'Ref'], ['Объект', 'Object']]) for (const key of [ru + end, en + by]) CANON_TYPES.objects.set(key.toLowerCase(), ru + end);
  }
  if (dot < 0) return CANON_TYPES.types.get(l) || name;
  const first = CANON_TYPES.objects.get(l.slice(0, dot));
  return first ? first + name.slice(dot) : name;
}
